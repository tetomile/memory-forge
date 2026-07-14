import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { MEDICAL_TAXONOMY_VERSION } from "@/features/medical-taxonomy/definitions";
import { medicalTaxonomyMutationSchema } from "@/features/medical-taxonomy/schema";
import { PRODUCT_EVENT_VERSION, productEventIdempotencyKey, type ProductEventName } from "@/features/product-events/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { trackProductEventBestEffort } from "@/lib/product-events/server";
import {
  addMedicalTaxonomyAssignment,
  backfillMedicalTaxonomy,
  deleteMedicalTaxonomyAssignment,
  getMedicalTaxonomySummary,
  listMedicalTaxonomyAssignments,
  listMedicalTaxonomyTerms,
  reviewMedicalTaxonomyAssignment,
} from "@/lib/supabase/medical-taxonomy-server";
import { createClient } from "@/lib/supabase/server";

const querySchema = z.object({ courseId: z.uuid().optional(), knowledgeItemId: z.uuid().optional() });

export async function GET(request: NextRequest) {
  try {
    const supabase = await requireUser();
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ error: "医学分類の検索条件が不正です" }, { status: 400 });
    const [terms, assignments, summary] = await Promise.all([
      listMedicalTaxonomyTerms(supabase),
      listMedicalTaxonomyAssignments({ supabase, ...query.data }),
      query.data.courseId ? getMedicalTaxonomySummary(supabase, query.data.courseId) : Promise.resolve(null),
    ]);
    await trackProductEventBestEffort(supabase, {
      eventName: "medical_taxonomy_viewed", eventVersion: PRODUCT_EVENT_VERSION,
      source: "route_handler", routeKey: "learning_object_list",
      entityIds: query.data.courseId ? { courseId: query.data.courseId } : {},
      idempotencyKey: productEventIdempotencyKey("medical_taxonomy_viewed", `${query.data.courseId ?? "all"}:${new Date().toISOString().slice(0, 10)}`),
      properties: { taxonomy_version: MEDICAL_TAXONOMY_VERSION },
    });
    return NextResponse.json({ taxonomyVersion: MEDICAL_TAXONOMY_VERSION, terms, assignments, summary });
  } catch (error: unknown) {
    return taxonomyError(error);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  try {
    const supabase = await requireUser();
    const parsed = medicalTaxonomyMutationSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "医学分類の操作内容が不正です" }, { status: 400 });
    if (parsed.data.action === "backfill") return NextResponse.json(await backfillMedicalTaxonomy(supabase));
    if (parsed.data.action === "delete") {
      await deleteMedicalTaxonomyAssignment(supabase, parsed.data.assignmentId);
      return NextResponse.json({ deleted: true });
    }
    const assignment = parsed.data.action === "add"
      ? await addMedicalTaxonomyAssignment({ supabase, ...parsed.data })
      : await reviewMedicalTaxonomyAssignment({
        supabase, assignmentId: parsed.data.assignmentId,
        reviewStatus: parsed.data.action === "confirm" ? "confirmed" : "rejected",
      });
    await trackAssignmentEvent(supabase, parsed.data.action, assignment);
    return NextResponse.json({ assignment });
  } catch (error: unknown) {
    return taxonomyError(error);
  }
}

async function requireUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError();
  return supabase;
}

async function trackAssignmentEvent(
  supabase: Awaited<ReturnType<typeof createClient>>,
  action: "add" | "confirm" | "reject",
  assignment: Awaited<ReturnType<typeof addMedicalTaxonomyAssignment>>,
) {
  const eventByAction: Record<typeof action, ProductEventName> = {
    add: "medical_taxonomy_assignment_added",
    confirm: "medical_taxonomy_assignment_confirmed",
    reject: "medical_taxonomy_assignment_rejected",
  };
  const eventName = eventByAction[action];
  await trackProductEventBestEffort(supabase, {
    eventName, eventVersion: PRODUCT_EVENT_VERSION, source: "route_handler", routeKey: "learning_object_detail",
    entityIds: { knowledgeItemId: assignment.knowledgeItemId },
    idempotencyKey: productEventIdempotencyKey(eventName, `${assignment.id}:${assignment.updatedAt}`),
    properties: {
      taxonomy_version: assignment.term.taxonomyVersion, dimension: assignment.term.dimension,
      term_code: assignment.term.code, assignment_source: assignment.assignmentSource,
      review_status: assignment.reviewStatus,
    },
  });
}

function taxonomyError(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
  console.error("Medical taxonomy route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "医学分類を操作できませんでした" }, { status: 500 });
}

class AuthenticationError extends Error {}
