import { NextResponse, type NextRequest } from "next/server";
import { FixtureRoundsEvaluationProvider } from "@/features/rounds/fallback-provider";
import type { RoundLocale } from "@/features/rounds/case";
import { evaluateRoundTurn, RoundEvaluationBoundaryError } from "@/features/rounds/engine";
import {
  assertRoundsModel,
  DEFAULT_ROUNDS_MODEL,
  OpenAIRoundsEvaluationProvider,
  RoundsProviderError,
} from "@/features/rounds/provider";
import { consumeRoundEvaluationAllowance } from "@/features/rounds/rate-limit";
import { roundRequestSchema } from "@/features/rounds/schema";
import { isSameOriginRequest } from "@/lib/http/security";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "This request must come from the Rounds demo.", code: "invalid_origin" }, { status: 403 });
  }
  const parsed = roundRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a response between 2 and 1,200 characters.", code: "invalid_request" }, { status: 400 });
  }
  const allowance = consumeRoundEvaluationAllowance(parsed.data.session_id);
  if (!allowance.allowed) {
    return NextResponse.json(
      { error: "This demo session has reached its evaluation limit. Start a new round later.", code: "rate_limited" },
      { status: 429, headers: { "retry-after": String(allowance.retryAfterSeconds) } },
    );
  }

  try {
    const locale = request.headers.get("x-rounds-locale") === "ja" ? "ja" : "en";
    const provider = parsed.data.mode === "fallback"
      ? new FixtureRoundsEvaluationProvider(locale)
      : configuredLiveProvider(locale);
    const result = await evaluateRoundTurn({
      phaseId: parsed.data.phase_id,
      answer: parsed.data.answer,
      sessionId: parsed.data.session_id,
      modeRequested: parsed.data.mode,
      provider,
    });
    return NextResponse.json(result, {
      headers: {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error: unknown) {
    const mapped = mapError(error);
    console.error("Rounds evaluation failed", {
      errorName: error instanceof Error ? error.name : "unknown",
      category: mapped.code,
      phaseId: parsed.data.phase_id,
      mode: parsed.data.mode,
    });
    return NextResponse.json(
      { error: mapped.message, code: mapped.code, fallbackAvailable: true },
      { status: mapped.status, headers: { "cache-control": "no-store" } },
    );
  }
}
function configuredLiveProvider(locale: RoundLocale): OpenAIRoundsEvaluationProvider {
  if (process.env.ROUNDS_LIVE_ENABLED !== "true") {
    throw new LiveRoundsConfigurationError("Live Mode is disabled for this deployment.");
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new LiveRoundsConfigurationError("Live Mode has no server-side OpenAI credential.");
  const model = assertRoundsModel(process.env.ROUNDS_OPENAI_MODEL?.trim() || DEFAULT_ROUNDS_MODEL);
  return new OpenAIRoundsEvaluationProvider(apiKey, model, fetch, locale);
}

function mapError(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof LiveRoundsConfigurationError) {
    return { status: 503, code: "live_unavailable", message: `${error.message} Choose verified Fallback Mode to continue.` };
  }
  if (error instanceof RoundsProviderError) {
    if (error.code === "timeout") return { status: 504, code: "live_timeout", message: "Live evaluation timed out. Retry once or switch to Fallback Mode." };
    if (error.code === "invalid_response") return { status: 502, code: "invalid_structured_output", message: "Live evaluation failed schema validation. Nothing was used for branching." };
    if (error.code === "refusal") return { status: 422, code: "model_refusal", message: "Live evaluation could not assess this answer. Revise it or switch to Fallback Mode." };
    return { status: 502, code: "live_provider_error", message: "Live evaluation is temporarily unavailable. Retry once or switch to Fallback Mode." };
  }
  if (error instanceof RoundEvaluationBoundaryError) {
    return { status: 502, code: "invalid_evidence_boundary", message: "The evaluation referenced content outside this phase. Nothing was used for branching." };
  }
  return { status: 500, code: "round_evaluation_failed", message: "The answer could not be evaluated safely. Retry or use Fallback Mode." };
}

class LiveRoundsConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LiveRoundsConfigurationError";
  }
}
