import type { Metadata } from "next";
import { RoundsExperience } from "@/app/rounds/rounds-experience";
import { getRoundPhase, ROUND_CASE, toPublicRoundPhase } from "@/features/rounds/case";

export const metadata: Metadata = {
  title: "Rounds — Every mistake becomes future practice",
  description: "A source-grounded clinical reasoning demo that turns missed concepts into future FSRS practice.",
};

export default function RoundsPage() {
  const liveAvailable = process.env.ROUNDS_LIVE_ENABLED === "true" && Boolean(process.env.OPENAI_API_KEY?.trim());
  return (
    <RoundsExperience
      caseTitle={ROUND_CASE.title}
      caseSubtitle={ROUND_CASE.subtitle}
      initialPhase={toPublicRoundPhase(getRoundPhase(ROUND_CASE.initialPhaseId))}
      liveAvailable={liveAvailable}
    />
  );
}
