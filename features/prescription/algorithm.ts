import { zonedDateKey } from "@/features/review/queue";
import { medicalTaxonomyPriorityWeight } from "@/features/medical-taxonomy/prescription";
import { applyAdaptiveRecallRepairFollowUps } from "@/features/recall-repair/adaptive";
import {
  DAILY_PRESCRIPTION_ALGORITHM_VERSION,
  type DailyPrescription,
  type DailyPrescriptionInput,
  type DailyPrescriptionItem,
  type DailyPrescriptionPlanStatus,
  type DailyPrescriptionReasonCode,
  type DailyPrescriptionQueueType,
  type PrescriptionCandidate,
  type PrescriptionProfile,
} from "@/features/prescription/schema";

export const DAILY_PRESCRIPTION_DEFAULTS = {
  dailyStudyMinutes: 20,
  timezone: "Asia/Tokyo",
  maxNewItems: 20,
  minimumItemSeconds: 25,
  defaultItemSeconds: { atomic_qa: 55, cloze: 65, cause_effect: 75, compare_contrast: 90 },
  examSoonDays: 14,
  highLapseCount: 2,
  lowRetrievability: 0.7,
  slowResponseSeconds: 60,
} as const;

const importanceScore = { essential: 500, important: 300, standard: 150, advanced: 50, excluded: -10_000 } as const;
const importanceRank = { essential: 0, important: 1, standard: 2, advanced: 3, excluded: 4 } as const;

const examCategoryWeights: Record<PrescriptionProfile["examType"], Partial<Record<PrescriptionCandidate["category"], number>>> = {
  cbt: { definition: 12, mechanism: 14, number: 10 },
  japanese_national_exam: { application: 15, sequence: 10, number: 12, cause: 8 },
  in_school_exam: { definition: 8, mechanism: 8, comparison: 8 },
  usmle: { application: 15, mechanism: 12, cause: 10, comparison: 10 },
  general_medicine: { definition: 6, mechanism: 6, application: 6 },
  custom: {},
} as const;

type CandidateWithEstimate = PrescriptionCandidate & {
  estimatedSeconds: number;
  queueType: DailyPrescriptionQueueType;
  dueAt: Date | null;
  overdueSeconds: number;
  score: number;
  reasonCodes: DailyPrescriptionReasonCode[];
};

export function createDailyPrescription(input: DailyPrescriptionInput): DailyPrescription {
  const profile = normalizeProfile(input);
  const prescriptionDate = zonedDateKey(input.now, profile.timezone);
  const daysUntilExam = profile.examDate === null ? null : daysBetween(prescriptionDate, profile.examDate);
  const estimatedByObject = estimateSecondsByCandidate(input.candidates);
  const chapterNewCounts = chapterNewCount(input.candidates);
  const previousDeferred = new Set(input.previousDeferredObjectIds ?? []);
  const candidates = input.candidates
    .filter((candidate) => candidate.importance !== "excluded" && candidate.groundingStatus === "grounded")
    .map((candidate) => describeCandidate(candidate, estimatedByObject.get(candidate.learningObjectId) ?? defaultSeconds(candidate.type), input.now, profile.timezone, profile, daysUntilExam, chapterNewCounts, previousDeferred));

  const overdue = candidates.filter((candidate) => candidate.queueType === "overdue_review").sort(compareCandidates);
  const due = candidates.filter((candidate) => candidate.queueType === "due_review" && candidate.dueAt !== null && zonedDateKey(candidate.dueAt, profile.timezone) === prescriptionDate).sort(compareCandidates);
  const fresh = candidates.filter((candidate) => candidate.state === null).sort(compareCandidates);
  const availableSeconds = profile.dailyStudyMinutes * 60;
  const selected: CandidateWithEstimate[] = [];
  let selectedSeconds = 0;

  for (const candidate of [...overdue, ...due]) {
    if (selectedSeconds + candidate.estimatedSeconds <= availableSeconds) {
      selected.push(candidate);
      selectedSeconds += candidate.estimatedSeconds;
    }
  }

  const deferredDueCount = overdue.length + due.length - selected.length;
  if (deferredDueCount === 0) {
    const remainingSeconds = Math.max(0, availableSeconds - selectedSeconds);
    const requiredNewPerDay = requiredNewPerDayForExam(fresh, daysUntilExam);
    const futureReviewReserve = forecastReviewReserveSeconds(candidates, input.now, profile.timezone);
    const maxByTime = Math.floor(Math.max(0, remainingSeconds - futureReviewReserve) / averageNewSeconds(fresh));
    const maxNew = Math.min(DAILY_PRESCRIPTION_DEFAULTS.maxNewItems, Math.max(0, maxByTime));
    const desiredNew = profile.examDate === null
      ? Math.floor(maxNew * newItemMultiplier(profile))
      : Math.min(maxNew, Math.max(Math.ceil(requiredNewPerDay * newItemMultiplier(profile)), 0));
    for (const candidate of fresh.slice(0, desiredNew)) {
      if (selectedSeconds + candidate.estimatedSeconds > availableSeconds) break;
      selected.push(candidate);
      selectedSeconds += candidate.estimatedSeconds;
    }
  }

  const baseItems = selected.map((candidate, index) => toPrescriptionItem(candidate, index + 1));
  const candidateItems = new Map(candidates.map((candidate) => [candidate.learningObjectId, toPrescriptionItem(candidate, 1)]));
  const adaptive = applyAdaptiveRecallRepairFollowUps({
    items: baseItems,
    allCandidateItems: candidateItems,
    candidates: input.adaptiveRecallRepairCandidates ?? [],
    profile,
    now: input.now,
    prescriptionDate,
    daysUntilExam,
  });
  const items = adaptive.items;
  const newCount = items.filter((item) => item.queueType === "new_learning").length;
  const selectedSecondsAfterRepair = items.reduce((sum, item) => sum + item.estimatedSeconds, 0);
  const dueCount = overdue.length + due.length;
  const priorityTopics = topicsFor(items);
  const sevenDayForecast = forecast(candidates, input.now, profile.timezone, fresh.length, newCount, daysUntilExam);
  const planStatus = determinePlanStatus({
    examDate: profile.examDate,
    daysUntilExam,
    fresh,
    overdue,
    due,
    newCount,
    deferredDueCount,
    availableSeconds,
    selectedSeconds: selectedSecondsAfterRepair,
  });
  const dueSeconds = [...overdue, ...due].reduce((sum, candidate) => sum + candidate.estimatedSeconds, 0);
  const essentialImportantNewCount = fresh.filter((candidate) => candidate.importance === "essential" || candidate.importance === "important").length;
  const overload = planStatus === "overloaded" ? {
    deferredDueCount,
    additionalMinutesSuggested: Math.max(0, Math.ceil((dueSeconds - availableSeconds) / 60)),
    essentialImportantNewCount,
    message: overloadMessage(deferredDueCount, daysUntilExam, essentialImportantNewCount),
  } : null;

  return {
    prescriptionDate,
    timezone: profile.timezone,
    courseId: profile.courseId,
    profileVersion: profile.profileVersion,
    examDate: profile.examDate,
    daysUntilExam,
    dailyStudyMinutes: profile.dailyStudyMinutes,
    planStatus,
    dueCount,
    overdueCount: overdue.length,
    newCount,
    deferredDueCount,
    estimatedMinutes: Math.ceil(selectedSecondsAfterRepair / 60),
    estimatedTotalAvailableMinutes: profile.dailyStudyMinutes,
    priorityTopics,
    sevenDayForecast,
    items,
    generatedAt: input.now.toISOString(),
    algorithmVersion: DAILY_PRESCRIPTION_ALGORITHM_VERSION,
    overload,
  };
}

export function resolveTimezone(timezone: string | null | undefined): string {
  const candidate = timezone?.trim() || DAILY_PRESCRIPTION_DEFAULTS.timezone;
  try {
    new Intl.DateTimeFormat("en", { timeZone: candidate }).format();
    return candidate;
  } catch {
    return DAILY_PRESCRIPTION_DEFAULTS.timezone;
  }
}

export function estimateSecondsByCandidate(candidates: readonly PrescriptionCandidate[]): Map<string, number> {
  const typeValues = new Map<PrescriptionCandidate["type"], number[]>();
  const all: number[] = [];
  for (const candidate of candidates) {
    const value = candidate.state?.averageResponseTimeMs ?? 0;
    if (value > 0) {
      const seconds = Math.ceil(value / 1000);
      all.push(seconds);
      typeValues.set(candidate.type, [...(typeValues.get(candidate.type) ?? []), seconds]);
    }
  }
  const overall = mean(all);
  const result = new Map<string, number>();
  for (const candidate of candidates) {
    const own = candidate.state?.averageResponseTimeMs ?? 0;
    const byType = mean(typeValues.get(candidate.type) ?? []);
    const seconds = own > 0 ? Math.ceil(own / 1000) : byType ?? overall ?? defaultSeconds(candidate.type);
    result.set(candidate.learningObjectId, Math.max(DAILY_PRESCRIPTION_DEFAULTS.minimumItemSeconds, seconds));
  }
  return result;
}

function normalizeProfile(input: DailyPrescriptionInput): DailyPrescriptionInput["profile"] {
  return {
    ...input.profile,
    dailyStudyMinutes: Math.min(720, Math.max(5, input.profile.dailyStudyMinutes || DAILY_PRESCRIPTION_DEFAULTS.dailyStudyMinutes)),
    timezone: resolveTimezone(input.profile.timezone),
  };
}

function describeCandidate(
  candidate: PrescriptionCandidate,
  estimatedSeconds: number,
  now: Date,
  timezone: string,
  profile: PrescriptionProfile,
  daysUntilExam: number | null,
  chapterCounts: ReadonlyMap<string, number>,
  previousDeferred: ReadonlySet<string>,
): CandidateWithEstimate {
  const dueAt = candidate.state ? new Date(candidate.state.dueAt) : null;
  const isOverdue = dueAt !== null && dueAt.getTime() < now.getTime() && zonedDateKey(dueAt, timezone) < zonedDateKey(now, timezone);
  const queueType: DailyPrescriptionQueueType = candidate.state === null ? "new_learning" : isOverdue ? "overdue_review" : "due_review";
  const overdueSeconds = dueAt === null ? 0 : Math.max(0, Math.floor((now.getTime() - dueAt.getTime()) / 1000));
  const reasonCodes = reasonCodesFor(candidate, queueType, estimatedSeconds, daysUntilExam, chapterCounts, previousDeferred);
  const state = candidate.state;
  const taxonomyPriority = candidate.state === null
    ? medicalTaxonomyPriorityWeight(candidate.medicalTaxonomy ?? [], profile)
    : { hasEffectiveTaxonomy: false, weight: 0 };
  const score = importanceScore[candidate.importance]
    + (queueType === "overdue_review" ? 10_000 + Math.min(1_000, overdueSeconds / 360) : queueType === "due_review" ? 5_000 : 0)
    + (state?.lapses ?? 0) * 80
    + candidate.history.againCount * 60
    + candidate.history.hardCount * 20
    + candidate.history.hintCount * 15
    + Math.round((1 - (state?.retrievability ?? 1)) * 100)
    + taxonomyPriority.weight
    + (taxonomyPriority.hasEffectiveTaxonomy ? 0 : categoryWeight(candidate, profile.examType))
    + (chapterCounts.get(candidate.chapter) ?? 0) * coverageWeight(profile)
    + (candidate.isPrerequisite ? 18 : 0)
    + generationPreferenceWeight(candidate, profile)
    + goalMatchWeight(candidate, profile.goal);
  return { ...candidate, estimatedSeconds, queueType, dueAt, overdueSeconds, score, reasonCodes };
}

function reasonCodesFor(
  candidate: PrescriptionCandidate,
  queueType: DailyPrescriptionQueueType,
  estimatedSeconds: number,
  daysUntilExam: number | null,
  chapterCounts: ReadonlyMap<string, number>,
  previousDeferred: ReadonlySet<string>,
): DailyPrescriptionReasonCode[] {
  const reasons: DailyPrescriptionReasonCode[] = [];
  if (queueType === "overdue_review") reasons.push("overdue");
  if (queueType === "due_review") reasons.push("due_today");
  if (candidate.importance === "essential") reasons.push("essential");
  if (candidate.importance === "important") reasons.push("important");
  if (candidate.history.againCount >= 2) reasons.push("repeated_again");
  if ((candidate.state?.lapses ?? 0) >= DAILY_PRESCRIPTION_DEFAULTS.highLapseCount) reasons.push("high_lapse_count");
  if (estimatedSeconds >= DAILY_PRESCRIPTION_DEFAULTS.slowResponseSeconds) reasons.push("slow_response");
  if ((candidate.state?.retrievability ?? 1) <= DAILY_PRESCRIPTION_DEFAULTS.lowRetrievability) reasons.push("low_retrievability");
  if (daysUntilExam !== null && daysUntilExam >= 0 && daysUntilExam <= DAILY_PRESCRIPTION_DEFAULTS.examSoonDays) reasons.push("exam_soon");
  if (queueType === "new_learning" && (chapterCounts.get(candidate.chapter) ?? 0) > 0) reasons.push("chapter_undercovered");
  if (queueType === "new_learning") reasons.push("new_item_needed");
  if (candidate.isPrerequisite) reasons.push("prerequisite");
  if (previousDeferred.has(candidate.learningObjectId)) reasons.push("carryover_from_previous_plan");
  return reasons.length > 0 ? reasons : ["due_today"];
}

function categoryWeight(candidate: PrescriptionCandidate, examType: PrescriptionProfile["examType"]): number {
  return examCategoryWeights[examType][candidate.category] ?? 0;
}

function newItemMultiplier(profile: PrescriptionProfile): number {
  const byLevel = profile.learnerLevel === "beginner" ? 0.75 : profile.learnerLevel === "advanced" ? 1.1 : 1;
  const byPreference = profile.generationPreference === "recall_focused" ? 0.9 : profile.generationPreference === "exam_focused" ? 1.05 : 1;
  return byLevel * byPreference;
}

function coverageWeight(profile: PrescriptionProfile): number {
  return profile.generationPreference === "understanding_focused" ? 8 : profile.learningMode === "medicine" ? 6 : 5;
}

function generationPreferenceWeight(candidate: PrescriptionCandidate, profile: PrescriptionProfile): number {
  if (profile.generationPreference === "exam_focused") return importanceScore[candidate.importance] >= importanceScore.important ? 25 : 0;
  if (profile.generationPreference === "understanding_focused") return candidate.isPrerequisite ? 20 : 0;
  if (profile.generationPreference === "recall_focused") return candidate.state === null ? -10 : 10;
  return 0;
}

function goalMatchWeight(candidate: PrescriptionCandidate, goal: string): number {
  const normalizedGoal = goal.trim().toLocaleLowerCase();
  if (normalizedGoal.length < 2) return 0;
  const haystack = `${candidate.chapter} ${candidate.category}`.toLocaleLowerCase();
  const tokens = normalizedGoal.split(/[\s、,，。・/]+/u).filter((token) => token.length >= 2).slice(0, 3);
  return tokens.some((token) => haystack.includes(token)) ? 12 : 0;
}

function compareCandidates(left: CandidateWithEstimate, right: CandidateWithEstimate): number {
  return right.score - left.score
    || (left.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (right.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER)
    || importanceRank[left.importance] - importanceRank[right.importance]
    || left.learningObjectId.localeCompare(right.learningObjectId);
}

function toPrescriptionItem(candidate: CandidateWithEstimate, order: number): DailyPrescriptionItem {
  return {
    learningObjectId: candidate.learningObjectId,
    queueType: candidate.queueType,
    order,
    estimatedSeconds: candidate.estimatedSeconds,
    reasonCodes: candidate.reasonCodes,
    dueAt: candidate.dueAt?.toISOString() ?? null,
    overdueSeconds: candidate.overdueSeconds,
    importance: candidate.importance,
    knowledgeItemId: candidate.knowledgeItemId,
    chapter: candidate.chapter,
    isNew: candidate.queueType === "new_learning",
  };
}

function topicsFor(items: readonly DailyPrescriptionItem[]): DailyPrescription["priorityTopics"] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.chapter, (counts.get(item.chapter) ?? 0) + 1);
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 3)
    .map(([chapter, itemCount]) => ({ chapter, itemCount }));
}

function forecast(
  candidates: readonly CandidateWithEstimate[],
  now: Date,
  timezone: string,
  unlearnedCount: number,
  selectedNewCount: number,
  daysUntilExam: number | null,
): DailyPrescription["sevenDayForecast"] {
  const newPerDay = daysUntilExam === null ? 0 : Math.min(DAILY_PRESCRIPTION_DEFAULTS.maxNewItems, Math.ceil(unlearnedCount / Math.max(1, daysUntilExam + 1)));
  return Array.from({ length: 7 }, (_, offset) => {
    const day = new Date(now.getTime() + offset * 86_400_000);
    const date = zonedDateKey(day, timezone);
    const due = candidates.filter((candidate) => candidate.dueAt !== null && zonedDateKey(candidate.dueAt, timezone) === date);
    const expectedNewCount = offset === 0 ? selectedNewCount : newPerDay;
    const dueSeconds = due.reduce((sum, candidate) => sum + candidate.estimatedSeconds, 0);
    const expectedNewSeconds = expectedNewCount * averageNewSeconds(candidates.filter((candidate) => candidate.queueType === "new_learning"));
    return {
      date,
      dueReviewCount: due.length,
      estimatedReviewMinutes: Math.ceil(dueSeconds / 60),
      expectedNewCount,
      expectedTotalMinutes: Math.ceil((dueSeconds + expectedNewSeconds) / 60),
      isApproximation: expectedNewCount > 0,
    };
  });
}

function determinePlanStatus(input: {
  examDate: string | null;
  daysUntilExam: number | null;
  fresh: readonly CandidateWithEstimate[];
  overdue: readonly CandidateWithEstimate[];
  due: readonly CandidateWithEstimate[];
  newCount: number;
  deferredDueCount: number;
  availableSeconds: number;
  selectedSeconds: number;
}): DailyPrescriptionPlanStatus {
  if (input.examDate === null) return "no_exam_date";
  const essentialOrImportant = input.fresh.filter((candidate) => candidate.importance === "essential" || candidate.importance === "important");
  if (essentialOrImportant.length === 0 && input.deferredDueCount === 0) return "completed";
  const days = input.daysUntilExam ?? 0;
  const requiredDaily = days < 0 ? essentialOrImportant.length : Math.ceil(essentialOrImportant.length / Math.max(1, days + 1));
  const averageNew = averageNewSeconds(essentialOrImportant);
  const dueSeconds = [...input.overdue, ...input.due].reduce((sum, candidate) => sum + candidate.estimatedSeconds, 0);
  const capacity = Math.floor(Math.max(0, input.availableSeconds - Math.min(dueSeconds, input.availableSeconds)) / averageNew);
  if (days < 0 || input.deferredDueCount > 0 || (requiredDaily > 0 && capacity === 0) || (days === 0 && essentialOrImportant.length > input.newCount)) return "overloaded";
  if (requiredDaily > Math.max(input.newCount, capacity) || input.selectedSeconds > input.availableSeconds * 0.95) return "at_risk";
  return "on_track";
}

function requiredNewPerDayForExam(fresh: readonly CandidateWithEstimate[], daysUntilExam: number | null): number {
  if (daysUntilExam === null) return 0;
  const important = fresh.filter((candidate) => candidate.importance === "essential" || candidate.importance === "important");
  const requiredScope = important.length > 0 ? important : fresh;
  return Math.ceil(requiredScope.length / Math.max(1, daysUntilExam + 1));
}

function forecastReviewReserveSeconds(candidates: readonly CandidateWithEstimate[], now: Date, timezone: string): number {
  const tomorrow = zonedDateKey(new Date(now.getTime() + 86_400_000), timezone);
  return candidates
    .filter((candidate) => candidate.dueAt !== null && zonedDateKey(candidate.dueAt, timezone) === tomorrow)
    .reduce((sum, candidate) => sum + Math.round(candidate.estimatedSeconds * 0.1), 0);
}

function averageNewSeconds(candidates: readonly Pick<CandidateWithEstimate, "estimatedSeconds">[]): number {
  return mean(candidates.map((candidate) => candidate.estimatedSeconds)) ?? DAILY_PRESCRIPTION_DEFAULTS.defaultItemSeconds.atomic_qa;
}

function chapterNewCount(candidates: readonly PrescriptionCandidate[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.state === null) counts.set(candidate.chapter, (counts.get(candidate.chapter) ?? 0) + 1);
  }
  return counts;
}

function defaultSeconds(type: PrescriptionCandidate["type"]): number {
  return DAILY_PRESCRIPTION_DEFAULTS.defaultItemSeconds[type];
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000);
}

function overloadMessage(deferredDueCount: number, daysUntilExam: number | null, essentialImportantNewCount: number): string {
  const due = deferredDueCount > 0 ? `今日すべての復習を終えなくても大丈夫です。${deferredDueCount}件は持ち越しとして表示します。` : "";
  const exam = daysUntilExam !== null && daysUntilExam >= 0 ? `試験まで${daysUntilExam}日なので、必須・重要の${essentialImportantNewCount}件を優先する選択肢があります。` : "";
  return `${due}${exam}新規を止めるか、利用可能時間を少し増やすと負荷を下げられます。`;
}
