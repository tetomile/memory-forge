import type { DailyPrescription } from "@/features/prescription/schema";
import { isOverdueInTimezone, zonedDateKey } from "@/features/review/queue";
import type { ActionableDashboard } from "@/features/dashboard/schema";

export type DashboardCourseInput = { id: string; title: string; subject: string; examDate: string | null; dailyStudyMinutes: number; documentCount?: number; processingDocumentCount?: number };
export type DashboardKnowledgeInput = { id: string; courseId: string; title: string; hierarchyPath: string[]; status: string };
export type DashboardObjectInput = { id: string; knowledgeItemId: string; status: string; groundingStatus: string; importance: string };
export type DashboardStateInput = { learningObjectId: string; dueAt: string; reviewCount: number };
export type DashboardLogInput = { learningObjectId: string; rating: "again" | "hard" | "good" | "easy"; reviewedAt: string };
export type DashboardFeedbackInput = { courseId: string; feedbackType: string };
export type DashboardSessionInput = { id: string; courseId: string | null; status: "active" | "paused" | "completed" | "abandoned"; startedAt: string; endedAt: string | null; actualMinutes: number | null; plannedMinutes: number; totalItems: number; completedItems: number; cardsReviewed: number; againCount: number; hardCount: number; goodCount: number; easyCount: number };

export type DashboardBuildInput = {
  now: Date;
  timezone: string;
  courses: DashboardCourseInput[];
  knowledgeItems: DashboardKnowledgeInput[];
  learningObjects: DashboardObjectInput[];
  states: DashboardStateInput[];
  logs: DashboardLogInput[];
  feedback: DashboardFeedbackInput[];
  sessions: DashboardSessionInput[];
  prescriptions: Map<string, DailyPrescription>;
  partialErrors?: ActionableDashboard["partialErrors"];
  selectedCourseId?: string | null;
};

function daysUntil(now: Date, date: string | null, timezone: string): number | null {
  if (!date) return null;
  const today = zonedDateKey(now, timezone);
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

function chapterFor(item: DashboardKnowledgeInput): string {
  return item.hierarchyPath[0] || item.title || "未分類";
}

function earliestDue(states: DashboardStateInput[], objectIds: Set<string>): string | null {
  const dues = states.filter((state) => objectIds.has(state.learningObjectId)).map((state) => state.dueAt).sort();
  return dues[0] ?? null;
}

export function buildActionableDashboard(input: DashboardBuildInput): ActionableDashboard {
  const activeSession = input.sessions.find((session) => session.status === "active" || session.status === "paused") ?? null;
  const knowledgeById = new Map(input.knowledgeItems.map((item) => [item.id, item]));
  const objectsByKnowledge = new Map<string, DashboardObjectInput[]>();
  for (const object of input.learningObjects) {
    const values = objectsByKnowledge.get(object.knowledgeItemId) ?? [];
    values.push(object);
    objectsByKnowledge.set(object.knowledgeItemId, values);
  }
  const stateByObject = new Map(input.states.map((state) => [state.learningObjectId, state]));
  const courseMetrics = input.courses.map((course) => {
    const knowledgeIds = new Set(input.knowledgeItems.filter((item) => item.courseId === course.id).map((item) => item.id));
    const objects = input.learningObjects.filter((object) => knowledgeIds.has(object.knowledgeItemId));
    const eligible = objects.filter((object) => object.status === "approved" && object.groundingStatus === "grounded");
    const states = eligible.flatMap((object) => {
      const state = stateByObject.get(object.id);
      return state ? [state] : [];
    });
    const prescription = input.prescriptions.get(course.id) ?? null;
    return {
      course,
      prescription,
      dueCount: states.filter((state) => zonedDateKey(new Date(state.dueAt), input.timezone) <= zonedDateKey(input.now, input.timezone)).length,
      overdueCount: states.filter((state) => isOverdueInTimezone(new Date(state.dueAt), input.now, input.timezone)).length,
      newCount: eligible.filter((object) => !stateByObject.has(object.id)).length,
      essentialUnlearnedCount: eligible.filter((object) => object.importance === "essential" && !stateByObject.has(object.id)).length,
      estimatedMinutes: prescription?.estimatedMinutes ?? null,
      documentCount: course.documentCount ?? 1,
      processingDocumentCount: course.processingDocumentCount ?? 0,
      hasKnowledge: knowledgeIds.size > 0,
      hasObjects: objects.length > 0,
      hasEligible: eligible.length > 0,
      hasUnapproved: objects.some((object) => object.status !== "approved" || object.groundingStatus !== "grounded"),
    };
  });
  const ordered = [...courseMetrics].sort((left, right) => {
    const leftActive = activeSession?.courseId === left.course.id ? 1 : 0;
    const rightActive = activeSession?.courseId === right.course.id ? 1 : 0;
    if (rightActive !== leftActive) return rightActive - leftActive;
    if (right.overdueCount !== left.overdueCount) return right.overdueCount - left.overdueCount;
    const statusRank = (value: DailyPrescription["planStatus"] | null) => value === "overloaded" ? 2 : value === "at_risk" ? 1 : 0;
    if (statusRank(right.prescription?.planStatus ?? null) !== statusRank(left.prescription?.planStatus ?? null)) return statusRank(right.prescription?.planStatus ?? null) - statusRank(left.prescription?.planStatus ?? null);
    const leftDays = daysUntil(input.now, left.course.examDate, input.timezone) ?? Number.MAX_SAFE_INTEGER;
    const rightDays = daysUntil(input.now, right.course.examDate, input.timezone) ?? Number.MAX_SAFE_INTEGER;
    if (leftDays !== rightDays) return leftDays - rightDays;
    if (right.essentialUnlearnedCount !== left.essentialUnlearnedCount) return right.essentialUnlearnedCount - left.essentialUnlearnedCount;
    return left.course.title.localeCompare(right.course.title, "ja");
  });
  const selected = input.selectedCourseId ? ordered.find((metric) => metric.course.id === input.selectedCourseId) ?? ordered[0] : ordered[0];
  const selectedCourseId = selected?.course.id ?? null;
  const courses = ordered.map((metric) => ({
    id: metric.course.id, title: metric.course.title, subject: metric.course.subject, examDate: metric.course.examDate,
    daysUntilExam: daysUntil(input.now, metric.course.examDate, input.timezone), dueCount: metric.dueCount, overdueCount: metric.overdueCount,
    newCount: metric.newCount, essentialUnlearnedCount: metric.essentialUnlearnedCount, estimatedMinutes: metric.estimatedMinutes, planStatus: metric.prescription?.planStatus ?? null,
    hasPrescription: Boolean(metric.prescription), isRecommended: metric.course.id === selectedCourseId,
  }));
  const primaryAction: ActionableDashboard["primaryAction"] = activeSession
    ? { kind: "resume", courseId: activeSession.courseId, sessionId: activeSession.id, title: "進行中の学習を再開", description: "中断したセッションをそのまま再開できます。" }
    : selected?.prescription?.id && selected.prescription.items.length > 0
      ? { kind: "start_prescription", courseId: selected.course.id, prescriptionId: selected.prescription.id, title: "今日の学習を始める", description: `${selected.prescription.estimatedMinutes}分・${selected.prescription.items.length}問の処方です。` }
      : selected && selected.documentCount === 0
        ? { kind: "upload_pdf", title: "PDFを追加", description: "この教材にはPDFがありません。アップロードして処理を始めてください。" }
        : selected && (selected.processingDocumentCount ?? 0) > 0
          ? { kind: "view_materials", courseId: selected.course.id, title: "PDFの処理状況を確認", description: "処理中のPDFがあります。完了後に知識項目と問題を作成できます。" }
          : selected && !selected.hasKnowledge
            ? { kind: "generate_questions", courseId: selected.course.id, title: "Knowledge Itemを作成", description: "PDFから知識項目を作成すると、問題を生成できます。" }
            : selected && !selected.hasObjects
              ? { kind: "generate_questions", courseId: selected.course.id, title: "問題を生成", description: "Knowledge Itemから根拠付き問題を作成してください。" }
              : selected?.hasEligible
                ? { kind: "create_plan", courseId: selected.course.id, title: "今日の計画を作成", description: "承認済み・根拠確認済みの問題から今日の処方を作成します。" }
                : selected?.hasUnapproved
                  ? { kind: "approve_questions", courseId: selected.course.id, title: "問題を確認・承認", description: "学習に使うには、根拠確認済みの問題を承認してください。" }
                  : { kind: "upload_pdf", title: "PDFを追加", description: "教材PDFを追加すると、知識項目と学習問題を作成できます。" };
  const coverage = selectedCourseId ? buildCoverage(input, selectedCourseId, knowledgeById, objectsByKnowledge, stateByObject) : [];
  const quality = selectedCourseId ? buildQuality(input, selectedCourseId, knowledgeById) : null;
  const recentSessions = input.sessions.slice(0, 12).map((session) => {
    const course = input.courses.find((item) => item.id === session.courseId);
    const objectIds = new Set(input.learningObjects.filter((object) => {
      const knowledge = knowledgeById.get(object.knowledgeItemId);
      return knowledge?.courseId === session.courseId;
    }).map((object) => object.id));
    return { ...session, courseTitle: course?.title ?? null, nextReviewAt: earliestDue(input.states, objectIds) };
  });
  return {
    timezone: input.timezone, generatedAt: input.now.toISOString(), selectedCourseId, courses, primaryAction,
    prescription: selected?.prescription ?? null, coverage, quality, recentSessions,
    partialErrors: input.partialErrors ?? [],
  };
}

function buildCoverage(input: DashboardBuildInput, courseId: string, knowledgeById: Map<string, DashboardKnowledgeInput>, objectsByKnowledge: Map<string, DashboardObjectInput[]>, stateByObject: Map<string, DashboardStateInput>) {
  const groups = new Map<string, DashboardKnowledgeInput[]>();
  for (const item of input.knowledgeItems.filter((value) => value.courseId === courseId)) {
    const chapter = chapterFor(item);
    groups.set(chapter, [...(groups.get(chapter) ?? []), item]);
  }
  return [...groups.entries()].map(([chapter, items]) => {
    const knowledgeIds = new Set(items.map((item) => item.id));
    const objects = input.learningObjects.filter((object) => knowledgeIds.has(object.knowledgeItemId));
    const grounded = objects.filter((object) => object.status === "approved" && object.groundingStatus === "grounded");
    const objectIds = new Set(objects.map((object) => object.id));
    const logs = input.logs.filter((log) => objectIds.has(log.learningObjectId));
    return {
      courseId, chapter, knowledgeItemCount: items.length, learningObjectCount: objects.length,
      groundedApprovedCount: grounded.length,
      unlearnedCount: grounded.filter((object) => !stateByObject.has(object.id)).length,
      startedCount: grounded.filter((object) => stateByObject.has(object.id)).length,
      reviewScheduledCount: grounded.filter((object) => {
        const state = stateByObject.get(object.id);
        return state !== undefined && zonedDateKey(new Date(state.dueAt), input.timezone) > zonedDateKey(input.now, input.timezone);
      }).length,
      overdueCount: grounded.filter((object) => {
        const state = stateByObject.get(object.id);
        return state !== undefined && isOverdueInTimezone(new Date(state.dueAt), input.now, input.timezone);
      }).length,
      needsReviewCount: objects.filter((object) => object.status !== "approved" || object.groundingStatus !== "grounded").length,
      noLearningObjectCount: items.filter((item) => (objectsByKnowledge.get(item.id) ?? []).length === 0).length,
      goodEasyCount: logs.filter((log) => log.rating === "good" || log.rating === "easy").length,
      againCount: logs.filter((log) => log.rating === "again").length,
    };
  }).sort((left, right) => left.chapter.localeCompare(right.chapter, "ja"));
}

function buildQuality(input: DashboardBuildInput, courseId: string, knowledgeById: Map<string, DashboardKnowledgeInput>) {
  const objects = input.learningObjects.filter((object) => knowledgeById.get(object.knowledgeItemId)?.courseId === courseId);
  const countGrounding = (value: string) => objects.filter((object) => object.groundingStatus === value).length;
  const feedback = input.feedback.filter((item) => item.courseId === courseId);
  return {
    courseId, totalLearningObjects: objects.length,
    approvedGroundedCount: objects.filter((object) => object.status === "approved" && object.groundingStatus === "grounded").length,
    needsReviewCount: countGrounding("needs_human_review") + objects.filter((object) => object.status === "needs_review").length,
    weakEvidenceCount: countGrounding("weak_evidence"), ambiguousAnswerCount: countGrounding("ambiguous_answer"),
    pageMismatchCount: countGrounding("page_mismatch"), missingSourceCount: countGrounding("missing_source"),
    duplicateCandidateCount: countGrounding("duplicate_candidate"), answerLeakCount: countGrounding("answer_leak"),
    userFeedbackCount: feedback.length,
    wrongFeedbackCount: feedback.filter((item) => item.feedbackType === "wrong").length,
    duplicateFeedbackCount: feedback.filter((item) => item.feedbackType === "duplicate").length,
    ambiguousFeedbackCount: feedback.filter((item) => item.feedbackType === "ambiguous").length,
    unapprovedCount: objects.filter((object) => object.status !== "approved").length,
  };
}
