export const activationMilestones = [
  "course_configured",
  "document_uploaded",
  "document_processed",
  "ten_verified_objects",
  "five_recall_attempts",
  "activated",
] as const;
export type ActivationMilestone = (typeof activationMilestones)[number];

export type ActivationFacts = {
  accountCreatedAt: string;
  now: string;
  courseConfigured: boolean;
  documentUploaded: boolean;
  documentProcessed: boolean;
  approvedGroundedCount: number;
  recallAttemptCount: number;
  firstValidRecallAt: string | null;
  activatedAt: string | null;
};

export type ActivationStatus = {
  accountCreatedAt: string;
  courseConfigured: boolean;
  documentUploaded: boolean;
  documentProcessed: boolean;
  approvedGroundedCount: number;
  recallAttemptCount: number;
  activated: boolean;
  activatedWithin24Hours: boolean;
  activatedAt: string | null;
  completedMilestones: ActivationMilestone[];
  missingMilestones: ActivationMilestone[];
  timeToFirstValueSeconds: number | null;
  timeToActivationSeconds: number | null;
};

export function deriveActivationStatus(facts: ActivationFacts): ActivationStatus {
  const completed: ActivationMilestone[] = [];
  if (facts.courseConfigured) completed.push("course_configured");
  if (facts.documentUploaded) completed.push("document_uploaded");
  if (facts.documentProcessed) completed.push("document_processed");
  if (facts.approvedGroundedCount >= 10) completed.push("ten_verified_objects");
  if (facts.recallAttemptCount >= 5) completed.push("five_recall_attempts");
  const activated = completed.length === 5;
  if (activated) completed.push("activated");
  const accountMs = Date.parse(facts.accountCreatedAt);
  const activationMs = facts.activatedAt ? Date.parse(facts.activatedAt) : Number.NaN;
  const firstValueMs = facts.firstValidRecallAt ? Date.parse(facts.firstValidRecallAt) : Number.NaN;
  const activatedWithin24Hours = activated && Number.isFinite(activationMs)
    && activationMs - accountMs <= 86_400_000 && activationMs >= accountMs;
  return {
    accountCreatedAt: facts.accountCreatedAt,
    courseConfigured: facts.courseConfigured,
    documentUploaded: facts.documentUploaded,
    documentProcessed: facts.documentProcessed,
    approvedGroundedCount: facts.approvedGroundedCount,
    recallAttemptCount: facts.recallAttemptCount,
    activated,
    activatedWithin24Hours,
    activatedAt: facts.activatedAt,
    completedMilestones: completed,
    missingMilestones: activationMilestones.filter((milestone) => !completed.includes(milestone)),
    timeToFirstValueSeconds: secondsBetween(accountMs, firstValueMs),
    timeToActivationSeconds: secondsBetween(accountMs, activationMs),
  };
}

export type ValidRecallAttempt = {
  reviewedAt: string;
  approved: boolean;
  grounded: boolean;
  answerSubmittedBeforeReveal: boolean;
  reviewLogPersisted: boolean;
  studySessionLinked: boolean;
  isTestData: boolean;
};

export function isValidRecallAttempt(attempt: ValidRecallAttempt): boolean {
  return attempt.approved
    && attempt.grounded
    && attempt.answerSubmittedBeforeReveal
    && attempt.reviewLogPersisted
    && attempt.studySessionLinked
    && !attempt.isTestData;
}

export function firstValidRecallAt(attempts: readonly ValidRecallAttempt[]): string | null {
  const valid = attempts.filter(isValidRecallAttempt).map((attempt) => attempt.reviewedAt)
    .filter((value) => Number.isFinite(Date.parse(value))).sort();
  return valid[0] ?? null;
}

export function timezoneDateKey(value: string | Date, timezone = "Asia/Tokyo"): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const year = values.get("year");
  const month = values.get("month");
  const day = values.get("day");
  if (!year || !month || !day) throw new Error("タイムゾーンの日付を取得できません");
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(dateKey: string, days: number): string {
  const value = new Date(`${dateKey}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function isRetentionDayActive(input: {
  accountCreatedAt: string;
  targetDay: 1 | 7;
  timezone?: string;
  validRecallAt: readonly string[];
  completedSessionAt: readonly string[];
}): boolean {
  const timezone = input.timezone ?? "Asia/Tokyo";
  const targetDate = addCalendarDays(timezoneDateKey(input.accountCreatedAt, timezone), input.targetDay);
  return [...input.validRecallAt, ...input.completedSessionAt]
    .some((timestamp) => Number.isFinite(Date.parse(timestamp)) && timezoneDateKey(timestamp, timezone) === targetDate);
}

export type VerifiedRetainedRecall = {
  reviewedAt: string;
  courseId: string;
  questionType: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast";
  rating: "again" | "hard" | "good" | "easy";
  approved: boolean;
  grounded: boolean;
  answerSubmittedBeforeReveal: boolean;
  reviewLogPersisted: boolean;
  isTestData: boolean;
  previousExposureAt: string | null;
  immediateRelearning: boolean;
};

export function isWeeklyVerifiedRetainedRecall(recall: VerifiedRetainedRecall, now: Date): boolean {
  const reviewedAt = Date.parse(recall.reviewedAt);
  const previousExposureAt = recall.previousExposureAt ? Date.parse(recall.previousExposureAt) : Number.NaN;
  return Number.isFinite(reviewedAt)
    && reviewedAt <= now.getTime()
    && reviewedAt > now.getTime() - 7 * 86_400_000
    && recall.approved
    && recall.grounded
    && recall.answerSubmittedBeforeReveal
    && recall.reviewLogPersisted
    && !recall.isTestData
    && (recall.rating === "good" || recall.rating === "easy")
    && Number.isFinite(previousExposureAt)
    && reviewedAt - previousExposureAt >= 86_400_000
    && !recall.immediateRelearning;
}

export type WeeklyVerifiedRetainedRecallMetrics = {
  currentWeekCount: number;
  previousWeekCount: number;
  weekOverWeekChange: number | null;
  courseBreakdown: Array<{ courseId: string; count: number }>;
  questionTypeBreakdown: Array<{ questionType: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast"; count: number }>;
};

export function weeklyVerifiedRetainedRecallMetrics(
  recalls: readonly VerifiedRetainedRecall[],
  now: Date,
): WeeklyVerifiedRetainedRecallMetrics {
  const current = recalls.filter((recall) => isWeeklyVerifiedRetainedRecall(recall, now));
  const previousNow = new Date(now.getTime() - 7 * 86_400_000);
  const previous = recalls.filter((recall) => isWeeklyVerifiedRetainedRecall(recall, previousNow));
  return {
    currentWeekCount: current.length,
    previousWeekCount: previous.length,
    weekOverWeekChange: previous.length === 0 ? null : (current.length - previous.length) / previous.length,
    courseBreakdown: countBy(current, (recall) => recall.courseId).map(([courseId, count]) => ({ courseId, count })),
    questionTypeBreakdown: countBy(current, (recall) => recall.questionType)
      .map(([questionType, count]) => ({ questionType: questionType as "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast", count })),
  };
}

export function median(values: readonly number[]): number | null {
  const sorted = values.filter(Number.isFinite).slice().sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  const center = sorted[middle];
  if (center === undefined) return null;
  return sorted.length % 2 === 1 ? center : (sorted[middle - 1]! + center) / 2;
}

function secondsBetween(start: number, end: number): number | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.floor((end - start) / 1000);
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Array<[string, number]> {
  const values = new Map<string, number>();
  for (const item of items) {
    const value = key(item);
    values.set(value, (values.get(value) ?? 0) + 1);
  }
  return [...values.entries()].sort(([left], [right]) => left.localeCompare(right));
}
