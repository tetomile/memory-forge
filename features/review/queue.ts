import type { ReviewQueueItem, StudySessionMode } from "@/features/review/types";

const IMPORTANCE_WEIGHT: Readonly<Record<ReviewQueueItem["object"]["importance"], number>> = {
  essential: 50,
  important: 30,
  standard: 15,
  advanced: 5,
  excluded: -1000,
};

export const DEFAULT_RESPONSE_TIME_MS = 45_000;

export function rankReviewQueue(
  items: readonly Omit<ReviewQueueItem, "score">[],
  mode: StudySessionMode,
  now: Date,
): ReviewQueueItem[] {
  return items
    .filter((item) => isEligibleForMode(item, mode, now))
    .map((item) => ({ ...item, score: queueScore(item, now) }))
    .sort((left, right) => right.score - left.score || left.object.id.localeCompare(right.object.id));
}

export function queueScore(item: Omit<ReviewQueueItem, "score">, now: Date): number {
  const dueAt = item.state ? new Date(item.state.dueAt) : null;
  const overdueHours = dueAt ? Math.max(0, now.getTime() - dueAt.getTime()) / 3_600_000 : 0;
  const lapseWeight = (item.state?.lapses ?? 0) * 12;
  const slowWeight = Math.min(20, Math.round((item.state?.averageResponseTimeMs ?? 0) / 15_000));
  const hintWeight = item.state?.fsrsState === "relearning" ? 10 : 0;
  return (item.isDue ? 100 : 0) + Math.min(48, overdueHours / 2) + IMPORTANCE_WEIGHT[item.object.importance]
    + lapseWeight + slowWeight + hintWeight;
}

export function estimateSessionItemCount(
  plannedMinutes: number,
  averageResponseTimeMs: number | null | undefined,
): number {
  const perItem = Math.max(15_000, averageResponseTimeMs ?? DEFAULT_RESPONSE_TIME_MS);
  return Math.max(1, Math.floor((plannedMinutes * 60_000) / perItem));
}

export function zonedDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year ?? "0000"}-${value.month ?? "00"}-${value.day ?? "00"}`;
}

export function isOverdueInTimezone(dueAt: Date, now: Date, timeZone: string): boolean {
  return dueAt.getTime() < now.getTime() && zonedDateKey(dueAt, timeZone) < zonedDateKey(now, timeZone);
}

function isEligibleForMode(item: Omit<ReviewQueueItem, "score">, mode: StudySessionMode, now: Date): boolean {
  if (item.object.importance === "excluded") return false;
  if (mode === "new") return item.state === null;
  if (mode === "review") return item.state !== null && new Date(item.state.dueAt) <= now;
  if (mode === "course") return true;
  return item.state === null || new Date(item.state.dueAt) <= now;
}
