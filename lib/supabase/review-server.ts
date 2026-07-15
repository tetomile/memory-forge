import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { judgeAnswer } from "@/features/review/answer";
import { scheduleReview, toPersistedCard } from "@/features/review/fsrs";
import { estimateSessionItemCount, isOverdueInTimezone, rankReviewQueue, zonedDateKey } from "@/features/review/queue";
import type {
  ApprovedLearningObject,
  ReviewQueueItem,
  ReviewSubmission,
  StoredReviewState,
  StudySession,
  StudySessionItem,
  StudySessionMode,
  StudySessionStatus,
} from "@/features/review/types";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import { groundingQualityFlagSchema, groundingStatusSchema } from "@/features/grounding/quality";
import { learningObjectTypeSchema } from "@/features/learning/schema";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import { comparisonAxisSchema, comparisonDifferenceSchema, comparisonModeSchema, comparisonSimilaritySchema } from "@/features/compare-contrast/schema";

const objectRowSchema = z.object({
  id: z.uuid(),
  knowledge_item_id: z.uuid(),
  type: learningObjectTypeSchema,
  cause_effect_direction: causeEffectDirectionSchema.nullable(),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  comparison_mode: comparisonModeSchema.nullable(),
  subject_a: z.string().nullable(),
  subject_b: z.string().nullable(),
  comparison_axes: z.array(comparisonAxisSchema),
  expected_similarities: z.array(comparisonSimilaritySchema),
  expected_differences: z.array(comparisonDifferenceSchema),
  prompt: z.string(),
  answer: z.string(),
  accepted_answers: z.array(z.string()),
  explanation: z.string(),
  hint: z.string().nullable(),
  misconception: z.string().nullable(),
  importance: knowledgeImportanceSchema,
  source_document_id: z.uuid(),
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  status: z.literal("approved"),
  grounding_status: groundingStatusSchema.extract(["grounded"]),
  grounding_flags: z.array(groundingQualityFlagSchema),
  grounding_checked_at: z.string().nullable(),
});

const knowledgeRowSchema = z.object({ id: z.uuid(), course_id: z.uuid(), hierarchy_path: z.array(z.string()), title: z.string() });
const courseRowSchema = z.object({ id: z.uuid(), title: z.string() });
const documentRowSchema = z.object({ id: z.uuid(), filename: z.string() });
const stateRowSchema = z.object({
  id: z.uuid(), user_id: z.uuid(), learning_object_id: z.uuid(),
  fsrs_state: z.enum(["new", "learning", "review", "relearning"]),
  due_at: z.string(), stability: z.number(), difficulty: z.number(), retrievability: z.number(),
  last_reviewed_at: z.string().nullable(), scheduled_days: z.number().int(), elapsed_days: z.number().int(),
  learning_steps: z.number().int(), reps: z.number().int(), lapses: z.number().int(), review_count: z.number().int(),
  average_response_time_ms: z.number().int(),
});

const sessionRowSchema = z.object({
  id: z.uuid(), course_id: z.uuid().nullable(), mode: z.enum(["today", "new", "review", "course", "minutes_5", "minutes_10"]),
  status: z.enum(["active", "paused", "completed", "abandoned"]), timezone: z.string(),
  planned_minutes: z.number().int(), total_items: z.number().int(), completed_items: z.number().int(),
  started_at: z.string(), ended_at: z.string().nullable(), again_count: z.number().int(), hard_count: z.number().int(),
  good_count: z.number().int(), easy_count: z.number().int(), cards_reviewed: z.number().int(),
  cards_correct: z.number().int(), cards_forgotten: z.number().int(),
});

const sessionItemRowSchema = z.object({
  id: z.uuid(), learning_object_id: z.uuid(), position: z.number().int().positive(), completed_at: z.string().nullable(),
});

const reviewResultSchema = z.object({
  reviewLogId: z.uuid(), nextDueAt: z.string(), nextState: z.enum(["new", "learning", "review", "relearning"]),
  scheduledDays: z.number().int(), duplicate: z.boolean(),
  isRecallRepair: z.boolean().optional(),
  recallRepairId: z.uuid().nullable().optional(),
  repairReason: z.enum(["knowledge_gap", "confusion", "causal_gap", "question_issue", "skip"]).nullable().optional(),
});
const persistedReviewResultSchema = z.object({
  id: z.uuid(),
  automatic_judgement: z.boolean(),
  next_due_at: z.string(),
  next_state: z.enum(["new", "learning", "review", "relearning"]),
  scheduled_days: z.number().int(),
});

export type CreateSessionInput = {
  mode: StudySessionMode;
  plannedMinutes: number;
  courseId: string | null;
  chapter?: string | null;
};

export type DashboardData = {
  timezone: string;
  dueCount: number;
  overdueCount: number;
  estimatedMinutes: number;
  forecast: Array<{ date: string; count: number }>;
  courses: Array<{ id: string; title: string }>;
};

export class SupabaseReviewRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async createSession(input: CreateSessionInput): Promise<{ session: StudySession; items: StudySessionItem[] }> {
    const timezone = await this.getTimezone();
    const now = new Date();
    const allItems = await this.loadOwnedApprovedObjects();
    const courseScoped = input.courseId ? allItems.filter((item) => item.courseId === input.courseId) : allItems;
    const scoped = input.chapter ? courseScoped.filter((item) => item.chapter === input.chapter) : courseScoped;
    if (input.mode === "course" && !input.courseId) throw new Error("教材を選択してください");
    if (input.chapter && !input.courseId) throw new Error("章を指定するには教材を選択してください");
    const states = await this.loadStates(scoped.map((object) => object.id));
    const stateByObjectId = new Map(states.map((state) => [state.learningObjectId, state]));
    const candidates = scoped.map((object) => toQueueCandidate(object, stateByObjectId.get(object.id) ?? null, now, timezone));
    const ranked = rankReviewQueue(candidates, input.mode, now);
    const average = averageResponseTimeMs(ranked);
    const limit = input.mode === "minutes_5" || input.mode === "minutes_10"
      ? estimateSessionItemCount(input.plannedMinutes, average)
      : 200;
    const queue = ranked.slice(0, limit);
    if (queue.length === 0) throw new Error("この条件で学習できる承認済み問題はありません");
    const sessionType = queue.every((item) => item.state === null) ? "new"
      : queue.every((item) => item.state !== null) ? "review" : "mixed";
    const { data, error } = await this.supabase.rpc("create_study_session", {
      p_course_id: input.courseId,
      p_mode: input.mode,
      p_session_type: sessionType,
      p_planned_minutes: input.plannedMinutes,
      p_timezone: timezone,
      p_learning_object_ids: queue.map((item) => item.object.id),
    });
    if (error || typeof data !== "string") throw new Error(`学習セッションを作成できませんでした: ${error?.message ?? "IDが不正です"}`);
    const snapshot = await this.getSession(data);
    if (!snapshot) throw new Error("作成した学習セッションを取得できませんでした");
    return snapshot;
  }

  async getActiveSession(): Promise<{ session: StudySession; items: StudySessionItem[] } | null> {
    const { data, error } = await this.supabase
      .from("study_sessions")
      .select("id")
      .in("status", ["active", "paused"])
      .order("last_activity_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`中断中の学習セッションを取得できませんでした: ${error.message}`);
    if (!data || typeof data.id !== "string") return null;
    return this.getSession(data.id);
  }

  async getSession(sessionId: string): Promise<{ session: StudySession; items: StudySessionItem[] } | null> {
    const { data, error } = await this.supabase.from("study_sessions").select("*").eq("id", sessionId).maybeSingle();
    if (error) throw new Error(`学習セッションを取得できませんでした: ${error.message}`);
    if (!data) return null;
    const session = mapSession(parseOrThrow(sessionRowSchema, data, "学習セッション"));
    const { data: itemData, error: itemError } = await this.supabase
      .from("study_session_items")
      .select("id, learning_object_id, position, completed_at")
      .eq("study_session_id", session.id)
      .order("position");
    if (itemError) throw new Error(`学習キューを取得できませんでした: ${itemError.message}`);
    const itemRows = z.array(sessionItemRowSchema).safeParse(itemData as unknown);
    if (!itemRows.success) throw new Error("学習キューの形式が不正です");
    const objects = await this.loadObjects(itemRows.data.map((item) => item.learning_object_id));
    const states = await this.loadStates(objects.map((object) => object.id));
    const objectById = new Map(objects.map((object) => [object.id, object]));
    const stateById = new Map(states.map((state) => [state.learningObjectId, state]));
    const items = itemRows.data.flatMap((row) => {
      const object = objectById.get(row.learning_object_id);
      if (!object) return [];
      const state = stateById.get(object.id) ?? null;
      return [{ id: row.id, position: row.position, completedAt: row.completed_at, object, state, isDue: state ? new Date(state.dueAt) <= new Date() : true, isOverdue: false, score: 0 }];
    });
    return { session, items };
  }

  async submitReview(input: ReviewSubmission): Promise<{
    reviewLogId: string;
    automaticJudgement: boolean;
    nextDueAt: string;
    nextState: string;
    scheduledDays: number;
    isRecallRepair: boolean;
    recallRepairId: string | null;
    repairReason: "knowledge_gap" | "confusion" | "causal_gap" | "question_issue" | "skip" | null;
  }> {
    const { data: persistedData, error: persistedError } = await this.supabase
      .from("review_logs")
      .select("id, automatic_judgement, next_due_at, next_state, scheduled_days")
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (persistedError) throw new Error(`回答の再送状態を確認できませんでした: ${persistedError.message}`);
    if (persistedData) {
      const persisted = parseOrThrow(persistedReviewResultSchema, persistedData, "保存済み回答");
      const { data: sessionItemData, error: sessionItemError } = await this.supabase
        .from("study_session_items")
        .select("is_recall_repair, recall_repair_id")
        .eq("review_log_id", persisted.id)
        .maybeSingle();
      if (sessionItemError) throw new Error(`再送された回答の種別を確認できませんでした: ${sessionItemError.message}`);
      const sessionItem = z.object({
        is_recall_repair: z.boolean(),
        recall_repair_id: z.uuid().nullable(),
      }).nullable().safeParse(sessionItemData as unknown);
      if (!sessionItem.success) throw new Error("再送された回答の種別が不正です");
      let repairReason: "knowledge_gap" | "confusion" | "causal_gap" | "question_issue" | "skip" | null = null;
      if (sessionItem.data?.recall_repair_id) {
        const { data: repairData, error: repairError } = await this.supabase
          .from("recall_repairs")
          .select("reason")
          .eq("id", sessionItem.data.recall_repair_id)
          .maybeSingle();
        if (repairError) throw new Error(`再送された補強理由を確認できませんでした: ${repairError.message}`);
        const repair = z.object({
          reason: z.enum(["knowledge_gap", "confusion", "causal_gap", "question_issue", "skip"]),
        }).nullable().safeParse(repairData as unknown);
        if (!repair.success) throw new Error("再送された補強理由が不正です");
        repairReason = repair.data?.reason ?? null;
      }
      return {
        reviewLogId: persisted.id,
        automaticJudgement: persisted.automatic_judgement,
        nextDueAt: persisted.next_due_at,
        nextState: persisted.next_state,
        scheduledDays: persisted.scheduled_days,
        isRecallRepair: sessionItem.data?.is_recall_repair ?? false,
        recallRepairId: sessionItem.data?.recall_repair_id ?? null,
        repairReason,
      };
    }
    const snapshot = await this.getSession(input.sessionId);
    const item = snapshot?.items.find((candidate) => candidate.id === input.sessionItemId);
    if (!snapshot || !item || item.object.id !== input.learningObjectId || item.completedAt) {
      throw new Error("学習中の問題が見つかりません");
    }
    if (snapshot.session.status !== "active") throw new Error("学習セッションを再開してから回答してください");
    const automatic = judgeAnswer(input.userAnswer, item.object.answer, item.object.acceptedAnswers);
    const reviewedAt = new Date();
    const scheduled = scheduleReview(item.state, input.rating, reviewedAt);
    const card = toPersistedCard(scheduled.card);
    const { data, error } = await this.supabase.rpc("record_study_review", {
      p_session_id: input.sessionId,
      p_session_item_id: input.sessionItemId,
      p_learning_object_id: input.learningObjectId,
      p_rating: input.rating,
      p_user_answer: input.userAnswer,
      p_automatic_judgement: automatic.correct,
      p_user_corrected_judgement: input.userCorrectedJudgement,
      p_response_time_ms: input.responseTimeMs,
      p_confidence_level: input.confidenceLevel,
      p_hint_used: input.hintUsed,
      p_idempotency_key: input.idempotencyKey,
      p_reviewed_at: reviewedAt.toISOString(),
      p_next_card: card,
      p_retrievability: scheduled.retrievability,
    });
    if (error) throw new Error(`回答結果を保存できませんでした: ${error.message}`);
    const result = reviewResultSchema.safeParse(data as unknown);
    if (!result.success) throw new Error("回答保存結果の形式が不正です");
    return {
      reviewLogId: result.data.reviewLogId,
      automaticJudgement: automatic.correct,
      nextDueAt: result.data.nextDueAt,
      nextState: result.data.nextState,
      scheduledDays: result.data.scheduledDays,
      isRecallRepair: result.data.isRecallRepair ?? false,
      recallRepairId: result.data.recallRepairId ?? null,
      repairReason: result.data.repairReason ?? null,
    };
  }

  async getApprovedLearningObject(objectId: string): Promise<ApprovedLearningObject | null> {
    const objects = await this.loadObjects([objectId]);
    return objects[0] ?? null;
  }

  async updateSessionStatus(sessionId: string, status: StudySessionStatus): Promise<StudySession> {
    const { data, error } = await this.supabase.rpc("finish_study_session", {
      p_session_id: sessionId,
      p_status: status,
    });
    if (error) throw new Error(`学習セッションを更新できませんでした: ${error.message}`);
    return mapSession(parseOrThrow(sessionRowSchema, data, "学習セッション"));
  }

  async getDashboard(): Promise<DashboardData> {
    const timezone = await this.getTimezone();
    const now = new Date();
    const objects = await this.loadOwnedApprovedObjects();
    const allStates = await this.loadStates(objects.map((object) => object.id));
    const statesByObjectId = new Map(allStates.map((state) => [state.learningObjectId, state]));
    const queue = rankReviewQueue(
      objects.map((object) => toQueueCandidate(object, statesByObjectId.get(object.id) ?? null, now, timezone)),
      "today",
      now,
    );
    const forecast = Array.from({ length: 7 }, (_, offset) => {
      const date = new Date(now.getTime() + offset * 86_400_000);
      const key = zonedDateKey(date, timezone);
      return { date: key, count: allStates.filter((state) => zonedDateKey(new Date(state.dueAt), timezone) === key).length };
    });
    const { data: coursesData, error: coursesError } = await this.supabase.from("courses").select("id, title").neq("status", "deleted").order("title");
    if (coursesError) throw new Error(`教材を取得できませんでした: ${coursesError.message}`);
    const courses = z.array(courseRowSchema).safeParse(coursesData as unknown);
    if (!courses.success) throw new Error("教材の形式が不正です");
    const dueCount = allStates.filter((state) => new Date(state.dueAt) <= now).length;
    const overdueCount = allStates.filter((state) => isOverdueInTimezone(new Date(state.dueAt), now, timezone)).length;
    const estimatedMinutes = Math.ceil((queue.length * (averageResponseTimeMs(queue) ?? 45_000)) / 60_000);
    return { timezone, dueCount, overdueCount, estimatedMinutes, forecast, courses: courses.data };
  }

  private async getTimezone(): Promise<string> {
    const { data, error } = await this.supabase.from("profiles").select("timezone").maybeSingle();
    if (error) throw new Error(`タイムゾーンを取得できませんでした: ${error.message}`);
    const parsed = z.object({ timezone: z.string().min(1).max(80) }).safeParse(data as unknown);
    return parsed.success ? parsed.data.timezone : "Asia/Tokyo";
  }

  private async loadOwnedApprovedObjects(): Promise<ApprovedLearningObject[]> {
    const { data, error } = await this.supabase
      .from("learning_objects")
      .select("id, knowledge_item_id, type, cause_effect_direction, cause, effect, comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences, prompt, answer, accepted_answers, explanation, hint, misconception, importance, source_document_id, source_page_start, source_page_end, source_excerpt, status, grounding_status, grounding_flags, grounding_checked_at")
      .eq("status", "approved")
      .eq("grounding_status", "grounded");
    if (error) throw new Error(`承認済み問題を取得できませんでした: ${error.message}`);
    const rows = z.array(objectRowSchema).safeParse(data as unknown);
    if (!rows.success) throw new Error("承認済み問題の形式が不正です");
    return this.hydrateObjects(rows.data);
  }

  private async loadObjects(ids: readonly string[]): Promise<ApprovedLearningObject[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.supabase
      .from("learning_objects")
      .select("id, knowledge_item_id, type, cause_effect_direction, cause, effect, comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences, prompt, answer, accepted_answers, explanation, hint, misconception, importance, source_document_id, source_page_start, source_page_end, source_excerpt, status, grounding_status, grounding_flags, grounding_checked_at")
      .in("id", ids)
      .eq("status", "approved")
      .eq("grounding_status", "grounded");
    if (error) throw new Error(`学習問題を取得できませんでした: ${error.message}`);
    const rows = z.array(objectRowSchema).safeParse(data as unknown);
    if (!rows.success) throw new Error("学習問題の形式が不正です");
    return this.hydrateObjects(rows.data);
  }

  private async hydrateObjects(rows: readonly z.infer<typeof objectRowSchema>[]): Promise<ApprovedLearningObject[]> {
    if (rows.length === 0) return [];
    const knowledgeIds = [...new Set(rows.map((row) => row.knowledge_item_id))];
    const documentIds = [...new Set(rows.map((row) => row.source_document_id))];
    const [{ data: knowledgeData, error: knowledgeError }, { data: documentData, error: documentError }] = await Promise.all([
      this.supabase.from("knowledge_items").select("id, course_id, hierarchy_path, title").in("id", knowledgeIds),
      this.supabase.from("documents").select("id, filename").in("id", documentIds),
    ]);
    if (knowledgeError || documentError) throw new Error(`学習問題の根拠を取得できませんでした: ${knowledgeError?.message ?? documentError?.message}`);
    const knowledge = z.array(knowledgeRowSchema).safeParse(knowledgeData as unknown);
    const documents = z.array(documentRowSchema).safeParse(documentData as unknown);
    if (!knowledge.success || !documents.success) throw new Error("学習問題の根拠形式が不正です");
    const courseIds = [...new Set(knowledge.data.map((row) => row.course_id))];
    const { data: courseData, error: courseError } = await this.supabase.from("courses").select("id, title").in("id", courseIds);
    if (courseError) throw new Error(`教材名を取得できませんでした: ${courseError.message}`);
    const courses = z.array(courseRowSchema).safeParse(courseData as unknown);
    if (!courses.success) throw new Error("教材名の形式が不正です");
    const knowledgeById = new Map(knowledge.data.map((row) => [row.id, row]));
    const documentById = new Map(documents.data.map((row) => [row.id, row]));
    const courseById = new Map(courses.data.map((row) => [row.id, row]));
    return rows.flatMap((row) => {
      const knowledgeRow = knowledgeById.get(row.knowledge_item_id);
      const document = documentById.get(row.source_document_id);
      const course = knowledgeRow ? courseById.get(knowledgeRow.course_id) : undefined;
      if (!knowledgeRow || !document || !course) return [];
      return [{
        id: row.id, knowledgeItemId: row.knowledge_item_id, courseId: course.id, courseTitle: course.title, chapter: knowledgeRow.hierarchy_path[0] || knowledgeRow.title || "未分類", sourceDocumentId: row.source_document_id,
        sourceFilename: document.filename, type: row.type, prompt: row.prompt, answer: row.answer,
        causeEffectDirection: row.cause_effect_direction, cause: row.cause, effect: row.effect,
        comparisonMode: row.comparison_mode, subjectA: row.subject_a, subjectB: row.subject_b,
        comparisonAxes: row.comparison_axes, expectedSimilarities: row.expected_similarities,
        expectedDifferences: row.expected_differences,
        acceptedAnswers: row.accepted_answers, explanation: row.explanation, hint: row.hint,
        misconception: row.misconception, importance: row.importance, sourcePageStart: row.source_page_start,
        sourcePageEnd: row.source_page_end, sourceExcerpt: row.source_excerpt,
        groundingStatus: row.grounding_status,
        groundingFlags: row.grounding_flags,
        groundingCheckedAt: row.grounding_checked_at,
      }];
    });
  }

  private async loadStates(objectIds: readonly string[]): Promise<StoredReviewState[]> {
    if (objectIds.length === 0) return [];
    const { data, error } = await this.supabase.from("review_states").select("*").in("learning_object_id", objectIds);
    if (error) throw new Error(`復習状態を取得できませんでした: ${error.message}`);
    const rows = z.array(stateRowSchema).safeParse(data as unknown);
    if (!rows.success) throw new Error("復習状態の形式が不正です");
    return rows.data.map((row) => ({
      id: row.id, userId: row.user_id, learningObjectId: row.learning_object_id, fsrsState: row.fsrs_state,
      dueAt: row.due_at, stability: row.stability, difficulty: row.difficulty, retrievability: row.retrievability,
      lastReviewedAt: row.last_reviewed_at, scheduledDays: row.scheduled_days, elapsedDays: row.elapsed_days,
      learningSteps: row.learning_steps, reps: row.reps, lapses: row.lapses, reviewCount: row.review_count,
      averageResponseTimeMs: row.average_response_time_ms,
    }));
  }
}

function toQueueCandidate(
  object: ApprovedLearningObject,
  state: StoredReviewState | null,
  now: Date,
  timezone: string,
): Omit<ReviewQueueItem, "score"> {
  const dueAt = state ? new Date(state.dueAt) : now;
  return { object, state, isDue: state === null || dueAt <= now, isOverdue: state !== null && isOverdueInTimezone(dueAt, now, timezone) };
}

function averageResponseTimeMs(items: readonly { state: StoredReviewState | null }[]): number | null {
  const values = items.map((item) => item.state?.averageResponseTimeMs ?? 0).filter((value) => value > 0);
  return values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function mapSession(row: z.infer<typeof sessionRowSchema>): StudySession {
  return {
    id: row.id, courseId: row.course_id, mode: row.mode, status: row.status, timezone: row.timezone,
    plannedMinutes: row.planned_minutes, totalItems: row.total_items, completedItems: row.completed_items,
    startedAt: row.started_at, endedAt: row.ended_at, againCount: row.again_count, hardCount: row.hard_count,
    goodCount: row.good_count, easyCount: row.easy_count, cardsReviewed: row.cards_reviewed,
    cardsCorrect: row.cards_correct, cardsForgotten: row.cards_forgotten,
  };
}

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${label}の形式が不正です`);
  return parsed.data;
}
