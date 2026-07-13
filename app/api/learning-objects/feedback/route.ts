import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import {
  feedbackOptionalCommentSchema,
  learningObjectFeedbackSchema,
  learningObjectFeedbackSourceContextSchema,
  learningObjectFeedbackTypeSchema,
} from "@/features/feedback/schema";
import { isSameOriginRequest } from "@/lib/http/security";
import { createClient } from "@/lib/supabase/server";

const objectIdSchema = z.object({ objectId: z.uuid() });
const toggleRequestSchema = z.object({
  objectId: z.uuid(),
  feedbackType: learningObjectFeedbackTypeSchema,
  sourceContext: learningObjectFeedbackSourceContextSchema,
  optionalComment: feedbackOptionalCommentSchema.optional(),
  studySessionId: z.uuid().nullable().optional(),
  reviewLogId: z.uuid().nullable().optional(),
});
const updateRequestSchema = z.object({
  feedbackId: z.uuid(),
  optionalComment: feedbackOptionalCommentSchema,
});
const deleteRequestSchema = z.object({ feedbackId: z.uuid() });
const feedbackRowSchema = learningObjectFeedbackSchema.transform((row) => row);
const toggleResponseSchema = z.object({
  active: z.boolean(),
  feedbackId: z.uuid().optional(),
  feedback: z.unknown().optional(),
});

export async function GET(request: NextRequest) {
  const parsed = objectIdSchema.safeParse({ objectId: request.nextUrl.searchParams.get("objectId") });
  if (!parsed.success) return NextResponse.json({ error: "問題IDが不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    await requireOwnedLearningObject(supabase, parsed.data.objectId);
    const { data, error } = await supabase
      .from("learning_object_feedback")
      .select("id, user_id, learning_object_id, feedback_type, optional_comment, source_context, study_session_id, review_log_id, course_id, learning_object_type, learning_object_status, grounding_status, user_edited, generation_item_id, course_study_profile_version, created_at, updated_at")
      .eq("learning_object_id", parsed.data.objectId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(`フィードバックを取得できませんでした: ${error.message}`);
    const feedback = z.array(databaseFeedbackRowSchema).safeParse(data as unknown);
    if (!feedback.success) throw new Error("フィードバック一覧の形式が不正です");
    return NextResponse.json({ feedback: feedback.data.map(mapFeedback) });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = toggleRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "フィードバック内容が不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    await requireOwnedLearningObject(supabase, parsed.data.objectId);
    const { data, error } = await supabase.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: parsed.data.objectId,
      p_feedback_type: parsed.data.feedbackType,
      p_optional_comment: parsed.data.optionalComment ?? "",
      p_source_context: parsed.data.sourceContext,
      p_study_session_id: parsed.data.studySessionId ?? null,
      p_review_log_id: parsed.data.reviewLogId ?? null,
    });
    if (error) throw new Error(`フィードバックを保存できませんでした: ${error.message}`);
    const result = toggleResponseSchema.safeParse(data as unknown);
    if (!result.success) throw new Error("フィードバック保存結果の形式が不正です");
    if (!result.data.active) return NextResponse.json({ active: false, feedbackId: result.data.feedbackId });
    const feedback = databaseFeedbackRowSchema.safeParse(result.data.feedback);
    if (!feedback.success) throw new Error("保存済みフィードバックの形式が不正です");
    return NextResponse.json({ active: true, feedback: mapFeedback(feedback.data) });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = updateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "コメントが不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    const { data, error } = await supabase.rpc("update_learning_object_feedback_comment", {
      p_feedback_id: parsed.data.feedbackId,
      p_optional_comment: parsed.data.optionalComment,
    });
    if (error) throw new Error(`コメントを更新できませんでした: ${error.message}`);
    const feedback = databaseFeedbackRowSchema.safeParse(data as unknown);
    if (!feedback.success) throw new Error("更新済みフィードバックの形式が不正です");
    return NextResponse.json({ feedback: mapFeedback(feedback.data) });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "不正な送信元です" }, { status: 403 });
  const parsed = deleteRequestSchema.safeParse({ feedbackId: request.nextUrl.searchParams.get("feedbackId") });
  if (!parsed.success) return NextResponse.json({ error: "フィードバックIDが不正です" }, { status: 400 });
  try {
    const supabase = await authenticatedClient();
    const { data, error } = await supabase.rpc("delete_learning_object_feedback", { p_feedback_id: parsed.data.feedbackId });
    if (error) throw new Error(`フィードバックを削除できませんでした: ${error.message}`);
    if (!z.uuid().safeParse(data).success) throw new Error("削除結果の形式が不正です");
    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    return errorResponse(error);
  }
}

const databaseFeedbackRowSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  learning_object_id: z.uuid(),
  feedback_type: learningObjectFeedbackTypeSchema,
  optional_comment: feedbackOptionalCommentSchema,
  source_context: learningObjectFeedbackSourceContextSchema,
  study_session_id: z.uuid().nullable(),
  review_log_id: z.uuid().nullable(),
  course_id: z.uuid(),
  learning_object_type: z.enum(["atomic_qa", "cloze"]),
  learning_object_status: z.enum(["draft", "needs_review", "approved", "hidden", "deleted"]),
  grounding_status: z.enum(["grounded", "weak_evidence", "ambiguous_answer", "page_mismatch", "missing_source", "duplicate_candidate", "answer_leak", "needs_human_review"]),
  user_edited: z.boolean(),
  generation_item_id: z.uuid().nullable(),
  course_study_profile_version: z.number().int().positive().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

function mapFeedback(row: z.infer<typeof databaseFeedbackRowSchema>): z.infer<typeof feedbackRowSchema> {
  return feedbackRowSchema.parse({
    id: row.id,
    userId: row.user_id,
    learningObjectId: row.learning_object_id,
    feedbackType: row.feedback_type,
    optionalComment: row.optional_comment,
    sourceContext: row.source_context,
    studySessionId: row.study_session_id,
    reviewLogId: row.review_log_id,
    courseId: row.course_id,
    learningObjectType: row.learning_object_type,
    learningObjectStatus: row.learning_object_status,
    groundingStatus: row.grounding_status,
    userEdited: row.user_edited,
    generationItemId: row.generation_item_id,
    courseStudyProfileVersion: row.course_study_profile_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AuthenticationError("ログインが必要です");
  return supabase;
}

async function requireOwnedLearningObject(supabase: Awaited<ReturnType<typeof createClient>>, objectId: string): Promise<void> {
  const { data, error } = await supabase.from("learning_objects").select("id").eq("id", objectId).maybeSingle();
  if (error) throw new Error(`問題を確認できませんでした: ${error.message}`);
  if (!data) throw new NotFoundError("問題が見つからないか、権限がありません");
}

function errorResponse(error: unknown) {
  if (error instanceof AuthenticationError) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof NotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
  console.error("Learning Object feedback route failed", { errorName: error instanceof Error ? error.name : "unknown" });
  return NextResponse.json({ error: error instanceof Error ? error.message : "フィードバックの処理に失敗しました" }, { status: 500 });
}

class AuthenticationError extends Error {}
class NotFoundError extends Error {}
