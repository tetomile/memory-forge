import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import { normalizeLearningText } from "@/features/learning/quality";

export const causalEvidenceStatusValues = [
  "supported", "missing", "ambiguous", "association_only", "multiple",
] as const;
export type CausalEvidenceStatus = typeof causalEvidenceStatusValues[number];

export type CausalEvidence = {
  status: CausalEvidenceStatus;
  direction: CauseEffectDirection | null;
};

const CAUSE_TO_EFFECT = [
  /(.{1,160}?)(?:により|によって|が原因で|のため|ので|すると|すれば|結果として|を引き起こし|を引き起こす|を生じさせ|につながり|につながる)(.{1,160})/u,
  /(.{1,160}?)\b(?:causes?|leads? to|results? in|produces?|increases?|decreases?)\b(.{1,160})/iu,
];
const EFFECT_TO_CAUSE = [
  /(.{1,160}?)(?:は|が)(.{1,160}?)(?:に起因する|によって生じる|の結果である)/u,
  /(.{1,160}?)\b(?:is caused by|results? from|is due to)\b(.{1,160})/iu,
];
const ASSOCIATION_ONLY = /(?:関連(?:する|がある)?|相関(?:する|がある)?|併存(?:する)?|associated with|correlat(?:e|es|ed|ion)|linked with)/iu;
const CAUSAL_MARKER = /(?:により|によって|が原因で|のため|ので|すると|すれば|結果として|引き起こ|生じさせ|つなが|起因する|によって生じる|の結果である|causes?|leads? to|results? in|results? from|produces?|is caused by|is due to|increases?|decreases?)/giu;

export function detectCausalEvidence(text: string): CausalEvidence {
  const value = text.normalize("NFKC").replace(/\s+/g, " ").trim();
  const markers = value.match(CAUSAL_MARKER) ?? [];
  if (ASSOCIATION_ONLY.test(value) && markers.length === 0) return { status: "association_only", direction: null };
  if (markers.length === 0) return { status: "missing", direction: null };
  if (markers.length > 1 || /(?:、|および|また| and ).{0,80}(?:引き起こ|生じ|つなが|result|cause|lead)/iu.test(value)) {
    return { status: "multiple", direction: null };
  }
  const causeToEffect = CAUSE_TO_EFFECT.some((pattern) => pattern.test(value));
  const effectToCause = EFFECT_TO_CAUSE.some((pattern) => pattern.test(value));
  if (causeToEffect === effectToCause) return { status: "ambiguous", direction: null };
  return { status: "supported", direction: causeToEffect ? "cause_to_effect" : "effect_to_cause" };
}

export function hasLexicalSupport(evidence: string, value: string): boolean {
  const normalizedEvidence = normalizeLearningText(evidence);
  const normalizedValue = normalizeLearningText(value);
  return Boolean(normalizedValue) && normalizedEvidence.includes(normalizedValue);
}

export function expectedCauseEffectAnswer(direction: CauseEffectDirection, cause: string, effect: string): string {
  return direction === "cause_to_effect" ? effect : cause;
}

export function hasExplicitCausalLink(evidence: string, cause: string, effect: string): boolean {
  const text = normalizeLearningText(evidence);
  const normalizedCause = normalizeLearningText(cause);
  const normalizedEffect = normalizeLearningText(effect);
  const causeIndex = text.indexOf(normalizedCause);
  const effectIndex = text.indexOf(normalizedEffect);
  if (causeIndex < 0 || effectIndex < 0 || causeIndex === effectIndex) return false;
  const start = Math.max(0, Math.min(causeIndex, effectIndex) - 4);
  const end = Math.min(text.length, Math.max(causeIndex + normalizedCause.length, effectIndex + normalizedEffect.length) + 4);
  const relationWindow = text.slice(start, end);
  return /(?:により|によって|が原因で|のため|ので|すると|すれば|結果として|引き起こ|生じさせ|つなが|起因する|によって生じる|の結果である|causes?|leadsto|results?in|results?from|produces?|iscausedby|isdueto|increases?|decreases?)/iu.test(relationWindow);
}

export function isCauseEffectTargetVariant(value: string, target: string, opposite: string): boolean {
  const normalizedValue = normalizeLearningText(value);
  const normalizedTarget = normalizeLearningText(target);
  const normalizedOpposite = normalizeLearningText(opposite);
  if (!normalizedValue || normalizedValue === normalizedOpposite) return false;
  if (normalizedValue.includes(normalizedTarget) || normalizedTarget.includes(normalizedValue)) return true;
  const valueGrams = bigrams(normalizedValue);
  const targetGrams = bigrams(normalizedTarget);
  if (valueGrams.size === 0 || targetGrams.size === 0) return false;
  const intersection = [...valueGrams].filter((gram) => targetGrams.has(gram)).length;
  return (2 * intersection) / (valueGrams.size + targetGrams.size) >= 0.7;
}

function bigrams(value: string): Set<string> {
  const result = new Set<string>();
  for (let index = 0; index < value.length - 1; index += 1) result.add(value.slice(index, index + 2));
  return result;
}
