import { scheduleReview, toPersistedCard } from "@/features/review/fsrs";
import type { RoundReviewCandidate } from "@/features/rounds/schema";

export type ScheduledRoundCandidate = {
  candidateId: string;
  dueAt: string;
  fsrsState: "new" | "learning" | "review" | "relearning";
  scheduledDays: number;
};

/**
 * Public Rounds is account-free. Approved candidates enter a browser-local
 * preview queue using the same FSRS adapter as authenticated study. Since the
 * candidate originated from a miss, its initial preview grade is Again. No DB
 * review state or review log is created here.
 */
export function scheduleApprovedRoundCandidates(
  approved: readonly RoundReviewCandidate[],
  scheduledAt: Date,
): ScheduledRoundCandidate[] {
  return approved.map((candidate) => {
    const next = scheduleReview(null, "again", scheduledAt);
    const card = toPersistedCard(next.card);
    return {
      candidateId: candidate.id,
      dueAt: card.dueAt,
      fsrsState: next.fsrsState,
      scheduledDays: card.scheduledDays,
    };
  });
}
