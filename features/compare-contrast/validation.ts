import {
  comparisonAxisSchema,
  type ComparisonAxis,
  type ComparisonDifference,
  type ComparisonMode,
  type ComparisonSimilarity,
} from "@/features/compare-contrast/schema";
import { normalizeLearningText } from "@/features/learning/quality";

export const comparisonEvidenceStatusValues = [
  "supported",
  "missing_subject",
  "missing_axis",
  "axis_mismatch",
  "insufficient_difference",
  "excessive_scope",
] as const;
export type ComparisonEvidenceStatus = typeof comparisonEvidenceStatusValues[number];

export type ComparisonEvidence = {
  status: ComparisonEvidenceStatus;
  subjectA: string | null;
  subjectB: string | null;
  axes: ComparisonAxis[];
  recommendedMode: ComparisonMode | null;
};

const AXIS_PATTERNS: Readonly<Record<ComparisonAxis, RegExp>> = {
  mechanism: /(?:機序|作用機序|病態|mechanism|pathophysiology)/iu,
  symptoms: /(?:症状|症候|所見|symptoms?|signs?)/iu,
  diagnosis: /(?:診断|鑑別|diagnos|differential)/iu,
  tests: /(?:検査|測定|画像|tests?|examin|imaging)/iu,
  treatment: /(?:治療|管理|投与|treat|therapy|management)/iu,
  complications: /(?:合併症|転帰|complications?|outcome)/iu,
  anatomy: /(?:解剖|構造|部位|anatomy|structure)/iu,
  physiology: /(?:生理|機能|physiology|function)/iu,
  adverse_effects: /(?:副作用|有害事象|adverse effects?|toxicity)/iu,
  numeric_thresholds: /(?:閾値|基準値|数値|以上|未満|threshold|cut-?off)/iu,
};

const SUBJECT_PATTERNS = [
  /(?:^|[。\n])\s*([^。\n:：]{1,40}?)と([^。\n:：]{1,40}?)(?:を比較(?:すると)?|の(?:違い|相違点|共通点)|では)/u,
  /\bcompare\s+(.{1,40}?)\s+(?:and|with)\s+(.{1,40}?)(?:[.:,]|\s+(?:by|across|using))/iu,
];
const DIFFERENCE_PATTERN = /(?:一方|対して|異な|違い|相違|より(?:高|低|多|少)|whereas|unlike|differs?|in contrast)/iu;
const SIMILARITY_PATTERN = /(?:共通|同様|いずれも|ともに|both|similarly|in common)/iu;
const DISTINGUISH_PATTERN = /(?:識別|見分け|鑑別|決め手|distinguish|distinguishing)/iu;

export function detectComparisonEvidence(text: string): ComparisonEvidence {
  const value = text.normalize("NFKC").replace(/[ \t]+/g, " ").trim();
  const subjects = extractSubjects(value);
  if (!subjects) return { status: "missing_subject", subjectA: null, subjectB: null, axes: [], recommendedMode: null };
  const axes = comparisonAxisSchema.options.filter((axis) => AXIS_PATTERNS[axis].test(value));
  if (axes.length === 0) return { status: "missing_axis", ...subjects, axes: [], recommendedMode: null };
  if (axes.length > 4) return { status: "excessive_scope", ...subjects, axes, recommendedMode: null };
  if (!DIFFERENCE_PATTERN.test(value)) return { status: "insufficient_difference", ...subjects, axes, recommendedMode: null };
  if (axes.length < 2) return { status: "axis_mismatch", ...subjects, axes, recommendedMode: null };
  const recommendedMode: ComparisonMode = DISTINGUISH_PATTERN.test(value)
    ? "choose_distinguishing_feature"
    : SIMILARITY_PATTERN.test(value) ? "similarities_and_differences" : "differences_only";
  return { status: "supported", ...subjects, axes: axes.slice(0, 4), recommendedMode };
}

export function hasComparisonAxisSupport(evidence: string, axis: ComparisonAxis): boolean {
  return AXIS_PATTERNS[axis].test(evidence);
}

export function comparePointHasSupport(evidence: string, value: string): boolean {
  const normalizedEvidence = normalizeLearningText(evidence);
  const normalizedValue = normalizeLearningText(value);
  return normalizedValue.length > 0 && normalizedEvidence.includes(normalizedValue);
}

export function axesApplyToBothSubjects(input: {
  evidence: string;
  subjectA: string;
  subjectB: string;
  differences: readonly ComparisonDifference[];
}): boolean {
  if (!comparePointHasSupport(input.evidence, input.subjectA) || !comparePointHasSupport(input.evidence, input.subjectB)) return false;
  return input.differences.every((point) => hasComparisonAxisSupport(input.evidence, point.axis)
    && comparePointHasSupport(input.evidence, point.subjectAFeature)
    && comparePointHasSupport(input.evidence, point.subjectBFeature));
}

export function comparisonPointsHaveSupport(
  evidence: string,
  similarities: readonly ComparisonSimilarity[],
  differences: readonly ComparisonDifference[],
): { similarities: boolean; differences: boolean } {
  return {
    similarities: similarities.every((point) => hasComparisonAxisSupport(evidence, point.axis)
      && comparePointHasSupport(evidence, point.sharedFeature)),
    differences: differences.length > 0 && differences.every((point) => hasComparisonAxisSupport(evidence, point.axis)
      && comparePointHasSupport(evidence, point.subjectAFeature)
      && comparePointHasSupport(evidence, point.subjectBFeature)),
  };
}

function extractSubjects(value: string): { subjectA: string; subjectB: string } | null {
  for (const pattern of SUBJECT_PATTERNS) {
    const match = value.match(pattern);
    const subjectA = match?.[1]?.trim();
    const subjectB = match?.[2]?.trim();
    if (subjectA && subjectB && normalizeLearningText(subjectA) !== normalizeLearningText(subjectB)) return { subjectA, subjectB };
  }
  return null;
}
