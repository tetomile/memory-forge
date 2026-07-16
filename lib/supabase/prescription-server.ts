import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDailyPrescription, resolveTimezone } from "@/features/prescription/algorithm";
import type { AdaptiveRecallRepairCandidate } from "@/features/recall-repair/adaptive";
import {
  adaptiveRecallRepairFollowUpPolicySchema,
  dailyPrescriptionPlanStatusSchema,
  dailyPrescriptionQueueTypeSchema,
  dailyPrescriptionReasonCodeSchema,
  dailyPrescriptionSchema,
  type DailyPrescription,
  type PrescriptionCandidate,
  type PrescriptionHistory,
  type PrescriptionProfile,
  type PrescriptionReviewState,
} from "@/features/prescription/schema";
import {
  generationPreferenceSchema,
  learnerLevelSchema,
  learningModeSchema,
  medicalExamTypeSchema,
} from "@/features/course-profile/schema";
import { groundingStatusSchema } from "@/features/grounding/quality";
import { knowledgeCategorySchema, knowledgeImportanceSchema } from "@/features/knowledge/schema";
import { learningObjectTypeSchema } from "@/features/learning/schema";
import { medicalTaxonomyDimensionSchema } from "@/features/medical-taxonomy/definitions";
import {
  medicalTaxonomyAssignmentSourceSchema,
  medicalTaxonomyReviewStatusSchema,
} from "@/features/medical-taxonomy/schema";

const courseRowSchema = z.object({ id: z.uuid(), status: z.literal("active") });
const userProfileRowSchema = z.object({ timezone: z.string().min(1).max(80), daily_study_minutes: z.number().int().min(5).max(720) });
const studyProfileRowSchema = z.object({
  profile_version: z.number().int().positive(),
  learning_mode: learningModeSchema,
  exam_type: medicalExamTypeSchema,
  learner_level: learnerLevelSchema,
  exam_date: z.iso.date().nullable(),
  daily_study_minutes: z.number().int().min(5).max(720),
  goal: z.string(),
  generation_preference: generationPreferenceSchema,
});
const objectRowSchema = z.object({
  id: z.uuid(),
  knowledge_item_id: z.uuid(),
  type: learningObjectTypeSchema,
  importance: knowledgeImportanceSchema,
  status: z.literal("approved"),
  grounding_status: groundingStatusSchema.extract(["grounded"]),
});
const knowledgeRowSchema = z.object({ id: z.uuid(), category: knowledgeCategorySchema, parent_id: z.uuid().nullable(), title: z.string().max(300) });
const stateRowSchema = z.object({
  learning_object_id: z.uuid(), due_at: z.string(), retrievability: z.number(), difficulty: z.number(), stability: z.number(),
  lapses: z.number().int().nonnegative(), review_count: z.number().int().nonnegative(), last_reviewed_at: z.string().nullable(), average_response_time_ms: z.number().int().nonnegative(),
});
const reviewLogRowSchema = z.object({ learning_object_id: z.uuid(), rating: z.enum(["again", "hard", "good", "easy"]), hint_used: z.boolean().nullable(), response_time_ms: z.number().int().nonnegative() });
const prerequisiteRowSchema = z.object({ prerequisite_id: z.uuid() });
const taxonomyAssignmentRowSchema = z.object({
  knowledge_item_id: z.uuid(),
  assignment_source: medicalTaxonomyAssignmentSourceSchema,
  review_status: medicalTaxonomyReviewStatusSchema,
  term: z.object({ taxonomy_version: z.string(), dimension: medicalTaxonomyDimensionSchema, code: z.string() }),
});
const rpcSaveResultSchema = z.object({ prescriptionId: z.uuid(), reused: z.boolean() });
const rpcStartResultSchema = z.object({ sessionId: z.uuid(), reused: z.boolean() });

const storedPrescriptionRowSchema = z.object({
  id: z.uuid(), course_id: z.uuid(), prescription_date: z.iso.date(), timezone: z.string().min(1).max(80), profile_version: z.number().int().nonnegative(),
  exam_date: z.iso.date().nullable(), days_until_exam: z.number().int().nullable(), daily_study_minutes: z.number().int().min(5).max(720),
  plan_status: dailyPrescriptionPlanStatusSchema, due_count: z.number().int().nonnegative(), overdue_count: z.number().int().nonnegative(),
  new_count: z.number().int().nonnegative(), deferred_due_count: z.number().int().nonnegative(), estimated_minutes: z.number().int().nonnegative(),
  available_seconds: z.number().int().positive(), priority_topics: z.unknown(), seven_day_forecast: z.unknown(), generated_at: z.string(), algorithm_version: z.string().min(1),
  completed_at: z.string().nullable(),
});
const storedPrescriptionItemRowSchema = z.object({
  learning_object_id: z.uuid(), queue_type: dailyPrescriptionQueueTypeSchema, queue_order: z.number().int().positive(), estimated_seconds: z.number().int().positive(),
  reason_codes: z.array(dailyPrescriptionReasonCodeSchema).min(1), due_at_snapshot: z.string().nullable(), overdue_seconds_snapshot: z.number().int().nonnegative(),
  importance_snapshot: knowledgeImportanceSchema, knowledge_item_id: z.uuid(), chapter_snapshot: z.string().max(300), is_new: z.boolean(), completed_at: z.string().nullable(),
  recall_repair_id: z.uuid().nullable(), recall_repair_target_date: z.iso.date().nullable(), recall_repair_not_before_at: z.string().nullable(),
  recall_repair_policy: adaptiveRecallRepairFollowUpPolicySchema.nullable(),
});
const completedRecallRepairRowSchema = z.object({ id: z.uuid(), repair_learning_object_id: z.uuid(), updated_at: z.string() });
const scheduledRecallRepairRowSchema = z.object({ recall_repair_id: z.uuid() });

export class SupabaseDailyPrescriptionRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async getOrCreateToday(courseId: string, now = new Date()): Promise<DailyPrescription> {
    const profile = await this.loadProfile(courseId);
    const candidates = await this.loadCandidates(courseId);
    const previousDeferredObjectIds = await this.loadPreviousDeferredObjectIds(courseId);
    const adaptiveRecallRepairCandidates = await this.loadAdaptiveRecallRepairCandidates(candidates);
    const fingerprint = inputFingerprint(profile, candidates, previousDeferredObjectIds, adaptiveRecallRepairCandidates);
    const prescription = createDailyPrescription({ now, profile, candidates, previousDeferredObjectIds, adaptiveRecallRepairCandidates });
    const { data, error } = await this.supabase.rpc("save_study_prescription", {
      p_course_id: courseId,
      p_prescription_date: prescription.prescriptionDate,
      p_timezone: prescription.timezone,
      p_profile_version: prescription.profileVersion,
      p_algorithm_version: prescription.algorithmVersion,
      p_input_fingerprint: fingerprint,
      p_plan_status: prescription.planStatus,
      p_exam_date: prescription.examDate,
      p_days_until_exam: prescription.daysUntilExam,
      p_daily_study_minutes: prescription.dailyStudyMinutes,
      p_estimated_minutes: prescription.estimatedMinutes,
      p_estimated_seconds: prescription.items.reduce((sum, item) => sum + item.estimatedSeconds, 0),
      p_available_seconds: prescription.dailyStudyMinutes * 60,
      p_due_count: prescription.dueCount,
      p_overdue_count: prescription.overdueCount,
      p_new_count: prescription.newCount,
      p_deferred_due_count: prescription.deferredDueCount,
      p_priority_topics: prescription.priorityTopics,
      p_seven_day_forecast: prescription.sevenDayForecast,
      p_items: prescription.items.map((item) => ({
        learning_object_id: item.learningObjectId,
        queue_type: item.queueType,
        queue_order: item.order,
        estimated_seconds: item.estimatedSeconds,
        reason_codes: item.reasonCodes,
        due_at_snapshot: item.dueAt,
        overdue_seconds_snapshot: item.overdueSeconds,
        importance_snapshot: item.importance,
        knowledge_item_id: item.knowledgeItemId,
        chapter_snapshot: item.chapter,
        is_new: item.isNew,
      })),
    });
    if (error) throw new Error(`今日の学習処方を保存できませんでした: ${error.message}`);
    const result = rpcSaveResultSchema.safeParse(data as unknown);
    if (!result.success) throw new Error("学習処方の保存結果が不正です");
    const followUps = prescription.items.flatMap((item) => item.recallRepairId && item.recallRepairPolicy ? [{
      repair_id: item.recallRepairId,
      learning_object_id: item.learningObjectId,
      target_date: item.recallRepairTargetDate,
      not_before_at: item.recallRepairNotBeforeAt,
      policy: item.recallRepairPolicy,
    }] : []);
    if (followUps.length > 0) {
      const { error: attachError } = await this.supabase.rpc("attach_own_adaptive_recall_repair_follow_ups", {
        p_prescription_id: result.data.prescriptionId,
        p_follow_ups: followUps,
      });
      if (attachError) throw new Error(`誤答修復の再確認を学習処方へ追加できませんでした: ${attachError.message}`);
    }
    const stored = await this.getById(result.data.prescriptionId);
    if (!stored) throw new Error("保存した学習処方を取得できませんでした");
    return stored;
  }

  async getById(prescriptionId: string): Promise<DailyPrescription | null> {
    const { data: parentData, error: parentError } = await this.supabase
      .from("study_prescriptions")
      .select("id, course_id, prescription_date, timezone, profile_version, exam_date, days_until_exam, daily_study_minutes, plan_status, due_count, overdue_count, new_count, deferred_due_count, estimated_minutes, available_seconds, priority_topics, seven_day_forecast, generated_at, algorithm_version, completed_at")
      .eq("id", prescriptionId)
      .maybeSingle();
    if (parentError) throw new Error(`学習処方を取得できませんでした: ${parentError.message}`);
    if (!parentData) return null;
    const parent = storedPrescriptionRowSchema.safeParse(parentData as unknown);
    if (!parent.success) throw new Error("学習処方の形式が不正です");
    const { data: itemData, error: itemError } = await this.supabase
      .from("study_prescription_items")
      .select("learning_object_id, queue_type, queue_order, estimated_seconds, reason_codes, due_at_snapshot, overdue_seconds_snapshot, importance_snapshot, knowledge_item_id, chapter_snapshot, is_new, completed_at, recall_repair_id, recall_repair_target_date, recall_repair_not_before_at, recall_repair_policy")
      .eq("prescription_id", prescriptionId)
      .order("queue_order");
    if (itemError) throw new Error(`学習処方の問題を取得できませんでした: ${itemError.message}`);
    const items = z.array(storedPrescriptionItemRowSchema).safeParse(itemData as unknown);
    if (!items.success) throw new Error("学習処方の問題形式が不正です");
    const priorityTopics = z.array(z.object({ chapter: z.string(), itemCount: z.number().int().positive() })).safeParse(parent.data.priority_topics);
    const forecast = z.array(z.object({
      date: z.iso.date(), dueReviewCount: z.number().int().nonnegative(), estimatedReviewMinutes: z.number().int().nonnegative(),
      expectedNewCount: z.number().int().nonnegative(), expectedTotalMinutes: z.number().int().nonnegative(), isApproximation: z.boolean(),
    })).length(7).safeParse(parent.data.seven_day_forecast);
    if (!priorityTopics.success || !forecast.success) throw new Error("学習処方の集計形式が不正です");
    const completedItemCount = items.data.filter((item) => item.completed_at !== null).length;
    const scheduledDueSeconds = items.data
      .filter((item) => !item.is_new)
      .reduce((sum, item) => sum + item.estimated_seconds, 0);
    const mapped = {
      id: parent.data.id,
      prescriptionDate: parent.data.prescription_date,
      timezone: parent.data.timezone,
      courseId: parent.data.course_id,
      profileVersion: parent.data.profile_version,
      examDate: parent.data.exam_date,
      daysUntilExam: parent.data.days_until_exam,
      dailyStudyMinutes: parent.data.daily_study_minutes,
      planStatus: parent.data.plan_status,
      dueCount: parent.data.due_count,
      overdueCount: parent.data.overdue_count,
      newCount: parent.data.new_count,
      deferredDueCount: parent.data.deferred_due_count,
      estimatedMinutes: parent.data.estimated_minutes,
      estimatedTotalAvailableMinutes: Math.ceil(parent.data.available_seconds / 60),
      priorityTopics: priorityTopics.data,
      sevenDayForecast: forecast.data,
      items: items.data.map((item) => ({
        learningObjectId: item.learning_object_id, queueType: item.queue_type, order: item.queue_order,
        estimatedSeconds: item.estimated_seconds, reasonCodes: item.reason_codes, dueAt: item.due_at_snapshot,
        overdueSeconds: item.overdue_seconds_snapshot, importance: item.importance_snapshot, knowledgeItemId: item.knowledge_item_id,
        chapter: item.chapter_snapshot, isNew: item.is_new, completedAt: item.completed_at,
        recallRepairId: item.recall_repair_id, recallRepairTargetDate: item.recall_repair_target_date,
        recallRepairNotBeforeAt: item.recall_repair_not_before_at, recallRepairPolicy: item.recall_repair_policy,
      })),
      generatedAt: parent.data.generated_at,
      algorithmVersion: parent.data.algorithm_version,
      completedItemCount,
      completionRate: items.data.length === 0 ? 0 : completedItemCount / items.data.length,
      overload: parent.data.plan_status === "overloaded" ? {
        deferredDueCount: parent.data.deferred_due_count,
        additionalMinutesSuggested: Math.max(0, Math.ceil((scheduledDueSeconds - parent.data.available_seconds) / 60)),
        essentialImportantNewCount: items.data.filter((item) => item.is_new && (item.importance_snapshot === "essential" || item.importance_snapshot === "important")).length,
        message: "今日すべてを終えなくても大丈夫です。持ち越しを確認し、必要なら新規を止めるか学習時間を少し増やしてください。",
      } : null,
    };
    const parsed = dailyPrescriptionSchema.safeParse(mapped);
    if (!parsed.success) throw new Error("保存した学習処方を検証できませんでした");
    return parsed.data;
  }

  async start(prescriptionId: string): Promise<{ sessionId: string; reused: boolean }> {
    const { data, error } = await this.supabase.rpc("start_study_prescription", { p_prescription_id: prescriptionId });
    if (error) throw new Error(`学習セッションを開始できませんでした: ${error.message}`);
    const parsed = rpcStartResultSchema.safeParse(data as unknown);
    if (!parsed.success) throw new Error("学習セッション開始結果が不正です");
    return parsed.data;
  }

  async delete(prescriptionId: string): Promise<void> {
    const { error } = await this.supabase.rpc("delete_study_prescription", { p_prescription_id: prescriptionId });
    if (error) throw new Error(`学習処方を削除できませんでした: ${error.message}`);
  }

  private async loadProfile(courseId: string): Promise<PrescriptionProfile> {
    const [{ data: courseData, error: courseError }, { data: userData, error: userError }, { data: profileData, error: profileError }] = await Promise.all([
      this.supabase.from("courses").select("id, status").eq("id", courseId).maybeSingle(),
      this.supabase.from("profiles").select("timezone, daily_study_minutes").maybeSingle(),
      this.supabase.from("course_study_profiles").select("profile_version, learning_mode, exam_type, learner_level, exam_date, daily_study_minutes, goal, generation_preference").eq("course_id", courseId).maybeSingle(),
    ]);
    if (courseError || userError || profileError) throw new Error(`学習処方の設定を取得できませんでした: ${courseError?.message ?? userError?.message ?? profileError?.message}`);
    const course = courseRowSchema.safeParse(courseData as unknown);
    if (!course.success) throw new Error("有効な教材が見つかりません");
    const user = userProfileRowSchema.safeParse(userData as unknown);
    const fallbackMinutes = user.success ? user.data.daily_study_minutes : 20;
    const fallbackTimezone = resolveTimezone(user.success ? user.data.timezone : null);
    if (!profileData) {
      return { courseId, profileVersion: 0, learningMode: "general", examType: "custom", learnerLevel: "beginner", examDate: null, dailyStudyMinutes: fallbackMinutes, goal: "", generationPreference: "balanced", timezone: fallbackTimezone };
    }
    const profile = studyProfileRowSchema.safeParse(profileData as unknown);
    if (!profile.success) throw new Error("学習プロファイルの形式が不正です");
    return {
      courseId, profileVersion: profile.data.profile_version, learningMode: profile.data.learning_mode, examType: profile.data.exam_type,
      learnerLevel: profile.data.learner_level, examDate: profile.data.exam_date, dailyStudyMinutes: profile.data.daily_study_minutes,
      goal: profile.data.goal, generationPreference: profile.data.generation_preference, timezone: fallbackTimezone,
    };
  }

  private async loadCandidates(courseId: string): Promise<PrescriptionCandidate[]> {
    const { data: objectData, error: objectError } = await this.supabase
      .from("learning_objects")
      .select("id, knowledge_item_id, type, importance, status, grounding_status")
      .eq("status", "approved")
      .eq("grounding_status", "grounded");
    if (objectError) throw new Error(`学習対象を取得できませんでした: ${objectError.message}`);
    const objects = z.array(objectRowSchema).safeParse(objectData as unknown);
    if (!objects.success) throw new Error("学習対象の形式が不正です");
    if (objects.data.length === 0) return [];
    const knowledgeIds = [...new Set(objects.data.map((row) => row.knowledge_item_id))];
    const { data: knowledgeData, error: knowledgeError } = await this.supabase
      .from("knowledge_items")
      .select("id, category, parent_id, title")
      .in("id", knowledgeIds)
      .eq("course_id", courseId);
    if (knowledgeError) throw new Error(`学習項目を取得できませんでした: ${knowledgeError.message}`);
    const knowledge = z.array(knowledgeRowSchema).safeParse(knowledgeData as unknown);
    if (!knowledge.success) throw new Error("学習項目の形式が不正です");
    const inCourseKnowledgeIds = knowledge.data.map((row) => row.id);
    if (inCourseKnowledgeIds.length === 0) return [];
    const objectIds = objects.data.map((row) => row.id);
    const [
      { data: stateData, error: stateError },
      { data: logData, error: logError },
      { data: prerequisiteData, error: prerequisiteError },
      { data: taxonomyData, error: taxonomyError },
    ] = await Promise.all([
      this.supabase.from("review_states").select("learning_object_id, due_at, retrievability, difficulty, stability, lapses, review_count, last_reviewed_at, average_response_time_ms").in("learning_object_id", objectIds),
      this.supabase.from("review_logs").select("learning_object_id, rating, hint_used, response_time_ms").in("learning_object_id", objectIds),
      this.supabase.from("knowledge_item_prerequisites").select("prerequisite_id").in("prerequisite_id", inCourseKnowledgeIds),
      this.supabase.from("knowledge_item_taxonomy_assignments")
        .select("knowledge_item_id, assignment_source, review_status, term:medical_taxonomy_terms!knowledge_item_taxonomy_assignments_taxonomy_term_id_fkey(taxonomy_version, dimension, code)")
        .in("knowledge_item_id", inCourseKnowledgeIds),
    ]);
    if (stateError || logError || prerequisiteError || taxonomyError) throw new Error(`復習履歴を取得できませんでした: ${stateError?.message ?? logError?.message ?? prerequisiteError?.message ?? taxonomyError?.message}`);
    const states = z.array(stateRowSchema).safeParse(stateData as unknown);
    const logs = z.array(reviewLogRowSchema).safeParse(logData as unknown);
    const prerequisites = z.array(prerequisiteRowSchema).safeParse(prerequisiteData as unknown);
    const taxonomyAssignments = z.array(taxonomyAssignmentRowSchema).safeParse(taxonomyData as unknown);
    if (!states.success || !logs.success || !prerequisites.success || !taxonomyAssignments.success) throw new Error("復習履歴の形式が不正です");
    const knowledgeById = new Map(knowledge.data.map((row) => [row.id, row]));
    const stateByObjectId = new Map(states.data.map((row) => [row.learning_object_id, mapState(row)]));
    const historyByObjectId = historyByObject(logs.data);
    const prerequisiteIds = new Set(prerequisites.data.map((row) => row.prerequisite_id));
    const taxonomyByKnowledgeItem = new Map<string, PrescriptionCandidate["medicalTaxonomy"]>();
    for (const row of taxonomyAssignments.data) {
      taxonomyByKnowledgeItem.set(row.knowledge_item_id, [
        ...(taxonomyByKnowledgeItem.get(row.knowledge_item_id) ?? []),
        {
          taxonomyVersion: row.term.taxonomy_version,
          dimension: row.term.dimension,
          code: row.term.code,
          assignmentSource: row.assignment_source,
          reviewStatus: row.review_status,
        },
      ]);
    }
    return objects.data.flatMap((object) => {
      const knowledgeItem = knowledgeById.get(object.knowledge_item_id);
      if (!knowledgeItem) return [];
      return [{
        learningObjectId: object.id, knowledgeItemId: object.knowledge_item_id, type: object.type, importance: object.importance,
        category: knowledgeItem.category, chapter: knowledgeItem.title || "未分類", groundingStatus: object.grounding_status,
        isPrerequisite: prerequisiteIds.has(knowledgeItem.id), state: stateByObjectId.get(object.id) ?? null,
        history: historyByObjectId.get(object.id) ?? { againCount: 0, hardCount: 0, hintCount: 0 },
        medicalTaxonomy: taxonomyByKnowledgeItem.get(knowledgeItem.id) ?? [],
      }];
    });
  }

  private async loadPreviousDeferredObjectIds(courseId: string): Promise<string[]> {
    const { data, error } = await this.supabase
      .from("study_prescriptions")
      .select("id")
      .eq("course_id", courseId)
      .is("completed_at", null)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`前回の学習処方を取得できませんでした: ${error.message}`);
    const id = z.object({ id: z.uuid() }).safeParse(data as unknown);
    if (!id.success) return [];
    const { data: itemData, error: itemError } = await this.supabase
      .from("study_prescription_items")
      .select("learning_object_id")
      .eq("prescription_id", id.data.id)
      .is("completed_at", null);
    if (itemError) throw new Error(`前回の持ち越しを取得できませんでした: ${itemError.message}`);
    const parsed = z.array(z.object({ learning_object_id: z.uuid() })).safeParse(itemData as unknown);
    return parsed.success ? parsed.data.map((item) => item.learning_object_id) : [];
  }

  private async loadAdaptiveRecallRepairCandidates(candidates: readonly PrescriptionCandidate[]): Promise<AdaptiveRecallRepairCandidate[]> {
    const learningObjectIds = candidates.map((candidate) => candidate.learningObjectId);
    if (learningObjectIds.length === 0) return [];
    const { data: repairData, error: repairError } = await this.supabase
      .from("recall_repairs")
      .select("id, repair_learning_object_id, updated_at")
      .eq("status", "completed")
      .in("repair_learning_object_id", learningObjectIds);
    if (repairError) throw new Error(`誤答修復の再確認候補を取得できませんでした: ${repairError.message}`);
    const repairs = z.array(completedRecallRepairRowSchema).safeParse(repairData as unknown);
    if (!repairs.success) throw new Error("誤答修復の再確認候補形式が不正です");
    if (repairs.data.length === 0) return [];
    const repairIds = repairs.data.map((repair) => repair.id);
    const { data: scheduledData, error: scheduledError } = await this.supabase
      .from("study_prescription_items")
      .select("recall_repair_id")
      .in("recall_repair_id", repairIds);
    if (scheduledError) throw new Error(`既に予定済みの誤答修復を取得できませんでした: ${scheduledError.message}`);
    const scheduled = z.array(scheduledRecallRepairRowSchema).safeParse(scheduledData as unknown);
    if (!scheduled.success) throw new Error("予定済み誤答修復の形式が不正です");
    const scheduledIds = new Set(scheduled.data.map((row) => row.recall_repair_id));
    return repairs.data
      .filter((repair) => !scheduledIds.has(repair.id))
      .map((repair) => ({ recallRepairId: repair.id, learningObjectId: repair.repair_learning_object_id, completedAt: repair.updated_at }));
  }
}

function mapState(row: z.infer<typeof stateRowSchema>): PrescriptionReviewState {
  return {
    dueAt: row.due_at, retrievability: row.retrievability, difficulty: row.difficulty, stability: row.stability,
    lapses: row.lapses, reviewCount: row.review_count, lastReviewedAt: row.last_reviewed_at, averageResponseTimeMs: row.average_response_time_ms,
  };
}

function historyByObject(rows: readonly z.infer<typeof reviewLogRowSchema>[]): Map<string, PrescriptionHistory> {
  const histories = new Map<string, PrescriptionHistory>();
  for (const row of rows) {
    const current = histories.get(row.learning_object_id) ?? { againCount: 0, hardCount: 0, hintCount: 0 };
    histories.set(row.learning_object_id, {
      againCount: current.againCount + (row.rating === "again" ? 1 : 0),
      hardCount: current.hardCount + (row.rating === "hard" ? 1 : 0),
      hintCount: current.hintCount + (row.hint_used ? 1 : 0),
    });
  }
  return histories;
}

function inputFingerprint(
  profile: PrescriptionProfile,
  candidates: readonly PrescriptionCandidate[],
  previousDeferredObjectIds: readonly string[],
  adaptiveRecallRepairCandidates: readonly AdaptiveRecallRepairCandidate[],
): string {
  const serialized = stableStringify({
    profile,
    previousDeferredObjectIds: [...previousDeferredObjectIds].sort(),
    adaptiveRecallRepairCandidates: [...adaptiveRecallRepairCandidates]
      .sort((left, right) => left.recallRepairId.localeCompare(right.recallRepairId)),
    candidates: [...candidates].sort((left, right) => left.learningObjectId.localeCompare(right.learningObjectId)).map((candidate) => ({
      id: candidate.learningObjectId, knowledgeItemId: candidate.knowledgeItemId, type: candidate.type, importance: candidate.importance,
      category: candidate.category, chapter: candidate.chapter, prerequisite: candidate.isPrerequisite, state: candidate.state, history: candidate.history,
      medicalTaxonomy: candidate.medicalTaxonomy ?? [],
    })),
  });
  let hash = 2_166_136_261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}
