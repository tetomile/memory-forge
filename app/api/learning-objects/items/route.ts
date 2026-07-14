import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
} from "@/features/learning/schema";
import {
  learningObjectActionUpdate,
  learningObjectEditUpdate,
} from "@/features/learning/editor";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import {
  compareContrastFieldsSchema,
  comparisonAxisSchema,
  comparisonDifferenceSchema,
  comparisonModeSchema,
  comparisonSimilaritySchema,
} from "@/features/compare-contrast/schema";

const actionSchema = z.object({
  objectIds: z.array(z.uuid()).min(1).max(100),
  action: z.enum(["approve", "hide", "delete"]),
});

const editSchema = z.object({
  objectId: z.uuid(),
  type: learningObjectTypeSchema,
  direction: causeEffectDirectionSchema.nullable(),
  cause: z.string().trim().min(1).max(1000).nullable(),
  effect: z.string().trim().min(1).max(1000).nullable(),
  comparisonMode: comparisonModeSchema.nullable(),
  subjectA: z.string().trim().min(1).max(300).nullable(),
  subjectB: z.string().trim().min(1).max(300).nullable(),
  comparisonAxes: z.array(comparisonAxisSchema).max(4),
  expectedSimilarities: z.array(comparisonSimilaritySchema).max(4),
  expectedDifferences: z.array(comparisonDifferenceSchema).max(4),
  prompt: z.string().trim().min(1).max(2000),
  answer: z.string().trim().min(1).max(1000),
  acceptedAnswers: z.array(z.string().trim().min(1).max(300)).max(20),
  explanation: z.string().trim().min(1).max(4000),
  hint: z.string().trim().max(1000).nullable(),
  misconception: z.string().trim().max(2000).nullable(),
  importance: knowledgeImportanceSchema,
  status: learningObjectStatusSchema.exclude(["deleted"]),
}).superRefine((value, context) => {
  const blanks = value.prompt.split("{{blank}}").length - 1;
  if (value.type === "cloze" && blanks !== 1) {
    context.addIssue({ code: "custom", path: ["prompt"], message: "Clozeには{{blank}}が1つ必要です" });
  }
  if (value.type === "atomic_qa" && blanks !== 0) {
    context.addIssue({ code: "custom", path: ["prompt"], message: "Atomic Q&Aには{{blank}}を使用できません" });
  }
  if (value.type === "cause_effect" && (!value.direction || !value.cause || !value.effect || blanks !== 0)) {
    context.addIssue({ code: "custom", path: ["direction"], message: "Cause/Effectには方向、原因、結果が必要です" });
  }
  if (value.type !== "cause_effect" && (value.direction !== null || value.cause !== null || value.effect !== null)) {
    context.addIssue({ code: "custom", path: ["direction"], message: "Cause/Effect以外には因果フィールドを設定できません" });
  }
  if (value.type === "compare_contrast") {
    const comparison = compareContrastFieldsSchema.safeParse({
      schemaVersion: "compare-contrast-v1",
      comparisonMode: value.comparisonMode,
      subjectA: value.subjectA,
      subjectB: value.subjectB,
      comparisonAxes: value.comparisonAxes,
      expectedSimilarities: value.expectedSimilarities,
      expectedDifferences: value.expectedDifferences,
    });
    if (!comparison.success) context.addIssue({ code: "custom", path: ["comparisonAxes"], message: "Compare/Contrastの構造が不正です" });
  } else if (value.comparisonMode !== null || value.subjectA !== null || value.subjectB !== null
    || value.comparisonAxes.length > 0 || value.expectedSimilarities.length > 0 || value.expectedDifferences.length > 0) {
    context.addIssue({ code: "custom", path: ["comparisonMode"], message: "Compare/Contrast以外には比較フィールドを設定できません" });
  }
});

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "問題操作が不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    const update = learningObjectActionUpdate(parsed.data.action);
    const { data, error } = await supabase
      .from("learning_objects")
      .update(update)
      .in("id", parsed.data.objectIds)
      .select("id, type, grounding_status");
    if (error) throw new Error(`問題を更新できませんでした: ${error.message}`);
    const updated = z.array(z.object({
      id: z.uuid(),
      type: learningObjectTypeSchema,
      grounding_status: z.string(),
    })).safeParse(data as unknown);
    if (!updated.success) throw new Error("更新結果の形式が不正です");
    if (updated.data.length !== parsed.data.objectIds.length) {
      return NextResponse.json({ error: "一部の問題が見つからないか、操作権限がありません" }, { status: 404 });
    }
    await Promise.all(updated.data.map(async ({ id }) => {
      const { error: groundingError } = await supabase.rpc("revalidate_learning_object_grounding", {
        p_learning_object_id: id,
      });
      if (groundingError) throw new Error(`問題の根拠を再検証できませんでした: ${groundingError.message}`);
    }));
    for (const object of updated.data) {
      await trackProductEventBestEffort(supabase, {
        eventName: parsed.data.action === "approve" ? "learning_object_approved" : "learning_object_rejected",
        eventVersion: PRODUCT_EVENT_VERSION,
        source: "route_handler",
        routeKey: "learning_object_list",
        entityIds: { learningObjectId: object.id },
        idempotencyKey: productEventIdempotencyKey(parsed.data.action === "approve" ? "learning_object_approved" : "learning_object_rejected", `${object.id}:${parsed.data.action}`),
        properties: parsed.data.action === "approve"
          ? { question_type: object.type, grounding_status: object.grounding_status }
          : { question_type: object.type, reason_code: parsed.data.action },
      });
    }
    return NextResponse.json({ ok: true, updated: updated.data.length });
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
    console.error("Learning Object bulk action failed", {
      action: parsed.data.action,
      count: parsed.data.objectIds.length,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "問題操作に失敗しました" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "編集内容が不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    const { data, error } = await supabase
      .from("learning_objects")
      .update(learningObjectEditUpdate(parsed.data))
      .eq("id", parsed.data.objectId)
      .neq("status", "deleted")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`問題を編集できませんでした: ${error.message}`);
    if (!data) return NextResponse.json({ error: "問題が見つかりません" }, { status: 404 });
    const { error: groundingError } = await supabase.rpc("revalidate_learning_object_grounding", {
      p_learning_object_id: data.id,
    });
    if (groundingError) throw new Error(`問題の根拠を再検証できませんでした: ${groundingError.message}`);
    await trackProductEventBestEffort(supabase, {
      eventName: "learning_object_edited",
      eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler",
      routeKey: "learning_object_detail",
      entityIds: { learningObjectId: data.id },
      idempotencyKey: productEventIdempotencyKey("learning_object_edited", `${data.id}:${new Date().toISOString().slice(0, 13)}`),
      properties: { question_type: parsed.data.type },
    });
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
    console.error("Learning Object edit failed", {
      objectId: parsed.data.objectId,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "問題編集に失敗しました" }, { status: 500 });
  }
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return supabase;
}

class AuthenticationError extends Error {}
