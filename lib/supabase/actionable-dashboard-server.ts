import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildActionableDashboard, type DashboardBuildInput } from "@/features/dashboard/summary";
import { actionableDashboardSchema, type ActionableDashboard, type DashboardBlock } from "@/features/dashboard/schema";
import { zonedDateKey } from "@/features/review/queue";
import { SupabaseDailyPrescriptionRepository } from "@/lib/supabase/prescription-server";
import type { DailyPrescription } from "@/features/prescription/schema";

const profileRowSchema = z.object({ timezone: z.string().min(1).max(80), daily_study_minutes: z.number().int().min(5).max(720) });
const courseRowSchema = z.object({ id: z.uuid(), title: z.string().min(1), subject: z.string(), status: z.literal("active") });
const courseProfileRowSchema = z.object({ course_id: z.uuid(), exam_date: z.iso.date().nullable(), daily_study_minutes: z.number().int().min(5).max(720) });
const documentRowSchema = z.object({ course_id: z.uuid(), extraction_status: z.string() });
const knowledgeRowSchema = z.object({ id: z.uuid(), course_id: z.uuid(), title: z.string(), hierarchy_path: z.array(z.string()), status: z.string() });
const objectRowSchema = z.object({ id: z.uuid(), knowledge_item_id: z.uuid(), status: z.string(), grounding_status: z.string(), importance: z.string() });
const stateRowSchema = z.object({ learning_object_id: z.uuid(), due_at: z.string(), review_count: z.number().int().nonnegative() });
const logRowSchema = z.object({ learning_object_id: z.uuid(), rating: z.enum(["again", "hard", "good", "easy"]), reviewed_at: z.string() });
const feedbackRowSchema = z.object({ course_id: z.uuid(), feedback_type: z.string() });
const sessionRowSchema = z.object({
  id: z.uuid(), course_id: z.uuid().nullable(), status: z.enum(["active", "paused", "completed", "abandoned"]),
  started_at: z.string(), ended_at: z.string().nullable(), actual_minutes: z.number().int().nullable(), planned_minutes: z.number().int(),
  total_items: z.number().int(), completed_items: z.number().int(),
  cards_reviewed: z.number().int(), again_count: z.number().int(), hard_count: z.number().int(), good_count: z.number().int(), easy_count: z.number().int(),
});
const prescriptionIndexRowSchema = z.object({ id: z.uuid(), course_id: z.uuid(), prescription_date: z.iso.date(), plan_status: z.enum(["on_track", "at_risk", "overloaded", "no_exam_date", "completed"]), estimated_minutes: z.number().int().nonnegative(), due_count: z.number().int().nonnegative(), overdue_count: z.number().int().nonnegative(), new_count: z.number().int().nonnegative() });

type PartialError = ActionableDashboard["partialErrors"][number];

export class DashboardCourseNotFoundError extends Error {}

export class SupabaseActionableDashboardRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async getDashboard(selectedCourseId: string | null = null, now = new Date()): Promise<ActionableDashboard> {
    const errors: PartialError[] = [];
    const profile = await this.loadProfile(errors);
    const courses = await this.loadCourses();
    if (selectedCourseId && !courses.some((course) => course.id === selectedCourseId)) throw new DashboardCourseNotFoundError("指定した教材を取得できません");
    if (courses.length === 0) {
      return actionableDashboardSchema.parse(buildActionableDashboard({ now, timezone: profile.timezone, courses: [], knowledgeItems: [], learningObjects: [], states: [], logs: [], feedback: [], sessions: [], prescriptions: new Map(), partialErrors: errors }));
    }
    const courseIds = courses.map((course) => course.id);
    const [studyProfiles, documents] = await Promise.all([
      this.loadOptional("courses", errors, () => this.loadCourseProfiles(courseIds), []),
      this.loadOptional("courses", errors, () => this.loadDocuments(courseIds), []),
    ]);
    const courseByProfile = new Map(studyProfiles.map((item) => [item.course_id, item]));
    const documentsByCourse = new Map<string, z.infer<typeof documentRowSchema>[]>();
    for (const document of documents) documentsByCourse.set(document.course_id, [...(documentsByCourse.get(document.course_id) ?? []), document]);
    const enrichedCourses = courses.map((course) => ({
      id: course.id, title: course.title, subject: course.subject,
      examDate: courseByProfile.get(course.id)?.exam_date ?? null,
      dailyStudyMinutes: courseByProfile.get(course.id)?.daily_study_minutes ?? profile.daily_study_minutes,
      documentCount: (documentsByCourse.get(course.id) ?? []).length,
      processingDocumentCount: (documentsByCourse.get(course.id) ?? []).filter((document) => document.extraction_status === "pending" || document.extraction_status === "processing").length,
    }));
    const knowledge = await this.loadOptional("coverage", errors, () => this.loadKnowledge(courseIds), []);
    const knowledgeIds = knowledge.map((item) => item.id);
    const objects = knowledgeIds.length > 0
      ? await this.loadOptional("coverage", errors, () => this.loadObjects(knowledgeIds), [])
      : [];
    const objectIds = objects.map((item) => item.id);
    const [states, logs, feedback, sessions, prescriptionIndex] = await Promise.all([
      objectIds.length > 0 ? this.loadOptional("coverage", errors, () => this.loadStates(objectIds), []) : Promise.resolve([]),
      objectIds.length > 0 ? this.loadOptional("coverage", errors, () => this.loadRecentLogs(objectIds), []) : Promise.resolve([]),
      this.loadOptional("quality", errors, () => this.loadFeedback(courseIds), []),
      this.loadOptional("sessions", errors, () => this.loadSessions(), []),
      this.loadOptional("plan", errors, () => this.loadPrescriptionIndex(courseIds), []),
    ]);
    const today = zonedDateKey(now, profile.timezone);
    const todayPlans = prescriptionIndex.filter((item) => item.prescription_date === today);
    const prescriptionByCourseId = new Map(todayPlans.map((item) => [item.course_id, item]));
    const prescriptions = new Map<string, DailyPrescription>([...prescriptionByCourseId.entries()].map(([courseId, plan]) => [courseId, indexedPrescription(plan, profile.timezone, now)]));
    const preliminary = buildActionableDashboard({
      now, timezone: profile.timezone, courses: enrichedCourses,
      knowledgeItems: knowledge.map((item) => ({ id: item.id, courseId: item.course_id, title: item.title, hierarchyPath: item.hierarchy_path, status: item.status })),
      learningObjects: objects.map((item) => ({ id: item.id, knowledgeItemId: item.knowledge_item_id, status: item.status, groundingStatus: item.grounding_status, importance: item.importance })),
      states: states.map((item) => ({ learningObjectId: item.learning_object_id, dueAt: item.due_at, reviewCount: item.review_count })),
      logs: logs.map((item) => ({ learningObjectId: item.learning_object_id, rating: item.rating, reviewedAt: item.reviewed_at })),
      feedback: feedback.map((item) => ({ courseId: item.course_id, feedbackType: item.feedback_type })),
      sessions: sessions.map((item) => ({ id: item.id, courseId: item.course_id, status: item.status, startedAt: item.started_at, endedAt: item.ended_at, actualMinutes: item.actual_minutes, plannedMinutes: item.planned_minutes, totalItems: item.total_items, completedItems: item.completed_items, cardsReviewed: item.cards_reviewed, againCount: item.again_count, hardCount: item.hard_count, goodCount: item.good_count, easyCount: item.easy_count })),
      prescriptions, partialErrors: errors, selectedCourseId,
    });
    const planCourseId = preliminary.selectedCourseId && prescriptionByCourseId.has(preliminary.selectedCourseId) ? preliminary.selectedCourseId : null;
    if (planCourseId) {
      const indexed = prescriptionByCourseId.get(planCourseId);
      if (indexed) {
        const result = await this.loadOptional("plan", errors, () => new SupabaseDailyPrescriptionRepository(this.supabase).getById(indexed.id), null);
        if (result) prescriptions.set(planCourseId, result);
      }
    }
    const buildInput: DashboardBuildInput = {
      now, timezone: profile.timezone, courses: enrichedCourses,
      knowledgeItems: knowledge.map((item) => ({ id: item.id, courseId: item.course_id, title: item.title, hierarchyPath: item.hierarchy_path, status: item.status })),
      learningObjects: objects.map((item) => ({ id: item.id, knowledgeItemId: item.knowledge_item_id, status: item.status, groundingStatus: item.grounding_status, importance: item.importance })),
      states: states.map((item) => ({ learningObjectId: item.learning_object_id, dueAt: item.due_at, reviewCount: item.review_count })),
      logs: logs.map((item) => ({ learningObjectId: item.learning_object_id, rating: item.rating, reviewedAt: item.reviewed_at })),
      feedback: feedback.map((item) => ({ courseId: item.course_id, feedbackType: item.feedback_type })),
      sessions: sessions.map((item) => ({ id: item.id, courseId: item.course_id, status: item.status, startedAt: item.started_at, endedAt: item.ended_at, actualMinutes: item.actual_minutes, plannedMinutes: item.planned_minutes, totalItems: item.total_items, completedItems: item.completed_items, cardsReviewed: item.cards_reviewed, againCount: item.again_count, hardCount: item.hard_count, goodCount: item.good_count, easyCount: item.easy_count })),
      prescriptions, partialErrors: errors, selectedCourseId,
    };
    return actionableDashboardSchema.parse(buildActionableDashboard(buildInput));
  }

  private async loadProfile(errors: PartialError[]) {
    try {
      const { data, error } = await this.supabase.from("profiles").select("timezone, daily_study_minutes").maybeSingle();
      if (error) throw new Error(error.message);
      const parsed = profileRowSchema.safeParse(data as unknown);
      return parsed.success ? parsed.data : { timezone: "Asia/Tokyo", daily_study_minutes: 20 };
    } catch {
      errors.push({ block: "courses", message: "学習設定を取得できないため、標準のタイムゾーンと学習時間で表示しています。" });
      return { timezone: "Asia/Tokyo", daily_study_minutes: 20 };
    }
  }

  private async loadCourses() {
    const { data, error } = await this.supabase.from("courses").select("id, title, subject, status").eq("status", "active").order("title");
    if (error) throw new Error(`教材を取得できませんでした: ${error.message}`);
    const parsed = z.array(courseRowSchema).safeParse(data as unknown);
    if (!parsed.success) throw new Error("教材データの形式が不正です");
    return parsed.data;
  }

  private async loadCourseProfiles(courseIds: string[]) { return this.readRows(this.supabase.from("course_study_profiles").select("course_id, exam_date, daily_study_minutes").in("course_id", courseIds), courseProfileRowSchema, "学習プロファイル"); }
  private async loadDocuments(courseIds: string[]) { return this.readRows(this.supabase.from("documents").select("course_id, extraction_status").in("course_id", courseIds), documentRowSchema, "PDF資料"); }
  private async loadKnowledge(courseIds: string[]) { return this.readRows(this.supabase.from("knowledge_items").select("id, course_id, title, hierarchy_path, status").in("course_id", courseIds).neq("status", "deleted"), knowledgeRowSchema, "知識項目"); }
  private async loadObjects(knowledgeIds: string[]) { return this.readRows(this.supabase.from("learning_objects").select("id, knowledge_item_id, status, grounding_status, importance").in("knowledge_item_id", knowledgeIds).neq("status", "deleted"), objectRowSchema, "学習問題"); }
  private async loadStates(objectIds: string[]) { return this.readRows(this.supabase.from("review_states").select("learning_object_id, due_at, review_count").in("learning_object_id", objectIds), stateRowSchema, "復習状態"); }
  private async loadRecentLogs(objectIds: string[]) { return this.readRows(this.supabase.from("review_logs").select("learning_object_id, rating, reviewed_at").in("learning_object_id", objectIds).order("reviewed_at", { ascending: false }).limit(500), logRowSchema, "直近の回答履歴"); }
  private async loadFeedback(courseIds: string[]) { return this.readRows(this.supabase.from("learning_object_feedback").select("course_id, feedback_type").in("course_id", courseIds), feedbackRowSchema, "品質フィードバック"); }
  private async loadSessions() { return this.readRows(this.supabase.from("study_sessions").select("id, course_id, status, started_at, ended_at, actual_minutes, planned_minutes, total_items, completed_items, cards_reviewed, again_count, hard_count, good_count, easy_count").order("started_at", { ascending: false }).limit(12), sessionRowSchema, "直近の学習セッション"); }
  private async loadPrescriptionIndex(courseIds: string[]) { return this.readRows(this.supabase.from("study_prescriptions").select("id, course_id, prescription_date, plan_status, estimated_minutes, due_count, overdue_count, new_count").in("course_id", courseIds).order("generated_at", { ascending: false }).limit(100), prescriptionIndexRowSchema, "学習処方"); }

  private async loadOptional<T>(block: DashboardBlock, errors: PartialError[], load: () => Promise<T>, fallback: T): Promise<T> {
    try { return await load(); } catch { errors.push({ block, message: `${blockLabel(block)}を取得できませんでした。もう一度お試しください。` }); return fallback; }
  }

  private async readRows<T extends z.ZodType>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>, schema: T, label: string): Promise<z.infer<T>[]> {
    const { data, error } = await query;
    if (error) throw new Error(`${label}を取得できませんでした: ${error.message}`);
    const parsed = z.array(schema).safeParse(data as unknown);
    if (!parsed.success) throw new Error(`${label}データの形式が不正です`);
    return parsed.data;
  }
}

function blockLabel(block: DashboardBlock): string {
  return { courses: "教材情報", plan: "今日の計画", coverage: "章別の進捗", quality: "品質の集計", sessions: "直近のセッション" }[block];
}

function indexedPrescription(plan: z.infer<typeof prescriptionIndexRowSchema>, timezone: string, now: Date): DailyPrescription {
  return {
    id: plan.id, courseId: plan.course_id, prescriptionDate: plan.prescription_date, timezone, profileVersion: 0,
    examDate: null, daysUntilExam: null, dailyStudyMinutes: 20, planStatus: plan.plan_status,
    dueCount: plan.due_count, overdueCount: plan.overdue_count, newCount: plan.new_count, deferredDueCount: 0, estimatedMinutes: plan.estimated_minutes, estimatedTotalAvailableMinutes: 20,
    priorityTopics: [], sevenDayForecast: Array.from({ length: 7 }, (_, offset) => ({ date: zonedDateKey(new Date(now.getTime() + offset * 86_400_000), timezone), dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: true })),
    items: [], generatedAt: now.toISOString(), algorithmVersion: "dashboard-index", completedItemCount: 0, completionRate: 0, overload: null,
  };
}
