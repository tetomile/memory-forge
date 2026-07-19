import type { Metadata } from "next";
import { RoundsExperience } from "@/app/rounds/rounds-experience";
import { getRoundPhase, ROUND_CASE, toPublicRoundPhase } from "@/features/rounds/case";

export const metadata: Metadata = {
  title: "Rounds — Every mistake becomes future practice",
  description: "A source-grounded clinical reasoning demo that turns missed concepts into future FSRS practice.",
  openGraph: {
    locale: "en_US",
    title: "Memory Forge: Rounds — Every mistake becomes future practice",
    description: "A three-minute synthetic clinical reasoning demo that turns missed concepts into source-grounded future practice.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Memory Forge: Rounds — Every mistake becomes future practice",
    description: "A three-minute synthetic clinical reasoning demo that turns missed concepts into source-grounded future practice.",
  },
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
