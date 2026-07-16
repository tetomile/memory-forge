import { zonedDateKey } from "@/features/review/queue";
import type {
  DailyPrescriptionItem,
  PrescriptionProfile,
} from "@/features/prescription/schema";

export const ADAPTIVE_RECALL_REPAIR_VERSION = "adaptive-grounded-recall-repair-v1" as const;
export const MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY = 3;
const DELAYED_EVALUATION_MODULUS = 4;
const SHORT_EXAM_RECHECK_HOURS = 9;

export type AdaptiveRecallRepairFollowUpPolicy =
  | "exam_0_2_hours"
  | "exam_0_2_next_day"
  | "exam_3_7_next_day"
  | "exam_3_7_day_3"
  | "exam_8_plus_next_day"
  | "exam_8_plus_day_7"
  | "fsrs_due";

export type AdaptiveRecallRepairCandidate = {
  recallRepairId: string;
  learningObjectId: string;
  completedAt: string;
};

export type AdaptiveRecallRepairSchedule = {
  policy: AdaptiveRecallRepairFollowUpPolicy;
  targetDate: string | null;
  notBeforeAt: string | null;
  isForcedByExamPlan: boolean;
};

type AdaptInput = {
  items: readonly DailyPrescriptionItem[];
  allCandidateItems: ReadonlyMap<string, DailyPrescriptionItem>;
  candidates: readonly AdaptiveRecallRepairCandidate[];
  profile: PrescriptionProfile;
  now: Date;
  prescriptionDate: string;
  daysUntilExam: number | null;
};

export type AdaptiveRecallRepairResult = {
  items: DailyPrescriptionItem[];
  scheduledCount: number;
};

/**
 * This is a selection layer, not an FSRS scheduler. It only annotates a
 * normally selected item or swaps an unstarted new-item slot of equal or
 * greater duration. Due and overdue items are never displaced.
 */
export function applyAdaptiveRecallRepairFollowUps(input: AdaptInput): AdaptiveRecallRepairResult {
  const items = input.items.map((item) => ({ ...item, reasonCodes: [...item.reasonCodes] }));
  const usedObjectIds = new Set(items.map((item) => item.learningObjectId));
  const selectedRepairIds = new Set<string>();
  const candidates = uniqueCandidates(input.candidates);

  for (const candidate of candidates) {
    if (selectedRepairIds.size >= MAX_ADAPTIVE_RECALL_REPAIRS_PER_DAY) break;
    const schedule = scheduleAdaptiveRecallRepair({
      recallRepairId: candidate.recallRepairId,
      completedAt: candidate.completedAt,
      examDate: input.profile.examDate,
      timezone: input.profile.timezone,
    });
    const matchingIndex = items.findIndex((item) => item.learningObjectId === candidate.learningObjectId && !item.recallRepairId);
    if (matchingIndex >= 0) {
      const item = items[matchingIndex];
      if (!item || !isScheduleEligible(schedule, input.now, input.prescriptionDate)) continue;
      items[matchingIndex] = annotateExistingItem(item, candidate.recallRepairId, schedule);
      selectedRepairIds.add(candidate.recallRepairId);
      continue;
    }

    if (!schedule.isForcedByExamPlan || !isScheduleEligible(schedule, input.now, input.prescriptionDate)) continue;
    const replacement = input.allCandidateItems.get(candidate.learningObjectId);
    if (!replacement || usedObjectIds.has(replacement.learningObjectId)) continue;
    const replacementIndex = items.findIndex((item) => item.queueType === "new_learning" && item.estimatedSeconds >= replacement.estimatedSeconds);
    if (replacementIndex < 0) continue;
    const current = items[replacementIndex];
    if (!current) continue;
    items[replacementIndex] = {
      ...replacement,
      queueType: "recall_repair_follow_up",
      order: current.order,
      isNew: false,
      reasonCodes: ["recall_repair_follow_up"],
      recallRepairId: candidate.recallRepairId,
      recallRepairTargetDate: schedule.targetDate,
      recallRepairNotBeforeAt: schedule.notBeforeAt,
      recallRepairPolicy: schedule.policy,
    };
    usedObjectIds.delete(current.learningObjectId);
    usedObjectIds.add(replacement.learningObjectId);
    selectedRepairIds.add(candidate.recallRepairId);
  }

  return { items, scheduledCount: selectedRepairIds.size };
}

export function scheduleAdaptiveRecallRepair(input: {
  recallRepairId: string;
  completedAt: string;
  examDate: string | null;
  timezone: string;
}): AdaptiveRecallRepairSchedule {
  if (input.examDate === null) {
    return { policy: "fsrs_due", targetDate: null, notBeforeAt: null, isForcedByExamPlan: false };
  }
  const completed = new Date(input.completedAt);
  if (Number.isNaN(completed.getTime())) {
    return { policy: "fsrs_due", targetDate: null, notBeforeAt: null, isForcedByExamPlan: false };
  }
  const completedDate = zonedDateKey(completed, input.timezone);
  const daysUntilExam = daysBetween(completedDate, input.examDate);
  if (daysUntilExam < 0) {
    return { policy: "fsrs_due", targetDate: null, notBeforeAt: null, isForcedByExamPlan: false };
  }
  const delayed = isDelayedEvaluationCandidate(input.recallRepairId);
  if (daysUntilExam <= 2) {
    if (delayed) {
      return { policy: "exam_0_2_next_day", targetDate: addDays(completedDate, 1), notBeforeAt: null, isForcedByExamPlan: false };
    }
    const notBefore = new Date(completed.getTime() + SHORT_EXAM_RECHECK_HOURS * 3_600_000);
    return {
      policy: "exam_0_2_hours",
      targetDate: zonedDateKey(notBefore, input.timezone),
      notBeforeAt: notBefore.toISOString(),
      isForcedByExamPlan: false,
    };
  }
  if (daysUntilExam <= 7) {
    return delayed
      ? { policy: "exam_3_7_day_3", targetDate: addDays(completedDate, 3), notBeforeAt: null, isForcedByExamPlan: true }
      : { policy: "exam_3_7_next_day", targetDate: addDays(completedDate, 1), notBeforeAt: null, isForcedByExamPlan: true };
  }
  return delayed
    ? { policy: "exam_8_plus_day_7", targetDate: addDays(completedDate, 7), notBeforeAt: null, isForcedByExamPlan: true }
    : { policy: "exam_8_plus_next_day", targetDate: addDays(completedDate, 1), notBeforeAt: null, isForcedByExamPlan: true };
}

export function isDelayedEvaluationCandidate(recallRepairId: string): boolean {
  let hash = 0;
  for (let index = 0; index < recallRepairId.length; index += 1) {
    hash = (Math.imul(hash, 31) + recallRepairId.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % DELAYED_EVALUATION_MODULUS === 0;
}

function annotateExistingItem(
  item: DailyPrescriptionItem,
  recallRepairId: string,
  schedule: AdaptiveRecallRepairSchedule,
): DailyPrescriptionItem {
  return {
    ...item,
    reasonCodes: item.reasonCodes.includes("recall_repair_follow_up")
      ? item.reasonCodes
      : [...item.reasonCodes, "recall_repair_follow_up"],
    recallRepairId,
    recallRepairTargetDate: schedule.targetDate,
    recallRepairNotBeforeAt: schedule.notBeforeAt,
    recallRepairPolicy: schedule.policy,
  };
}

function isScheduleEligible(schedule: AdaptiveRecallRepairSchedule, now: Date, prescriptionDate: string): boolean {
  if (schedule.policy === "fsrs_due") return true;
  if (schedule.targetDate === null || schedule.targetDate > prescriptionDate) return false;
  return schedule.notBeforeAt === null || new Date(schedule.notBeforeAt).getTime() <= now.getTime();
}

function uniqueCandidates(candidates: readonly AdaptiveRecallRepairCandidate[]): AdaptiveRecallRepairCandidate[] {
  const seenRepairs = new Set<string>();
  const seenObjects = new Set<string>();
  return [...candidates]
    .sort((left, right) => left.completedAt.localeCompare(right.completedAt) || left.recallRepairId.localeCompare(right.recallRepairId))
    .filter((candidate) => {
      if (seenRepairs.has(candidate.recallRepairId) || seenObjects.has(candidate.learningObjectId)) return false;
      seenRepairs.add(candidate.recallRepairId);
      seenObjects.add(candidate.learningObjectId);
      return true;
    });
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}
