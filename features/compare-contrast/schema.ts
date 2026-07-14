import { z } from "zod";

export const COMPARE_CONTRAST_SCHEMA_VERSION = "compare-contrast-v1" as const;

export const comparisonModeSchema = z.enum([
  "similarities_and_differences",
  "differences_only",
  "choose_distinguishing_feature",
]);

export const comparisonAxisSchema = z.enum([
  "mechanism",
  "symptoms",
  "diagnosis",
  "tests",
  "treatment",
  "complications",
  "anatomy",
  "physiology",
  "adverse_effects",
  "numeric_thresholds",
]);

export const comparisonSimilaritySchema = z.object({
  axis: comparisonAxisSchema,
  sharedFeature: z.string().trim().min(1).max(500),
}).strict();

export const comparisonDifferenceSchema = z.object({
  axis: comparisonAxisSchema,
  subjectAFeature: z.string().trim().min(1).max(500),
  subjectBFeature: z.string().trim().min(1).max(500),
}).strict();

export const compareContrastFieldsSchema = z.object({
  schemaVersion: z.literal(COMPARE_CONTRAST_SCHEMA_VERSION),
  comparisonMode: comparisonModeSchema,
  subjectA: z.string().trim().min(1).max(300),
  subjectB: z.string().trim().min(1).max(300),
  comparisonAxes: z.array(comparisonAxisSchema).min(2).max(4),
  expectedSimilarities: z.array(comparisonSimilaritySchema).max(4),
  expectedDifferences: z.array(comparisonDifferenceSchema).min(1).max(4),
}).strict().superRefine((value, context) => {
  const normalizedA = normalize(value.subjectA);
  const normalizedB = normalize(value.subjectB);
  if (normalizedA === normalizedB) {
    context.addIssue({ code: "custom", path: ["subjectB"], message: "subjectA and subjectB must differ" });
  }
  if (new Set(value.comparisonAxes).size !== value.comparisonAxes.length) {
    context.addIssue({ code: "custom", path: ["comparisonAxes"], message: "comparisonAxes must be unique" });
  }
  const pointAxes = [...value.expectedSimilarities, ...value.expectedDifferences].map((point) => point.axis);
  if (pointAxes.some((axis) => !value.comparisonAxes.includes(axis))) {
    context.addIssue({ code: "custom", path: ["comparisonAxes"], message: "Every comparison point must use a declared axis" });
  }
  if (value.comparisonAxes.some((axis) => !pointAxes.includes(axis))) {
    context.addIssue({ code: "custom", path: ["comparisonAxes"], message: "Every axis must have a comparison point" });
  }
  if (value.expectedSimilarities.length + value.expectedDifferences.length > 4) {
    context.addIssue({ code: "custom", path: ["comparisonAxes"], message: "A comparison may contain at most four points" });
  }
  if (value.comparisonMode === "similarities_and_differences" && value.expectedSimilarities.length === 0) {
    context.addIssue({ code: "custom", path: ["expectedSimilarities"], message: "This mode requires a supported similarity" });
  }
  if (value.comparisonMode !== "similarities_and_differences" && value.expectedSimilarities.length > 0) {
    context.addIssue({ code: "custom", path: ["expectedSimilarities"], message: "This mode does not include similarities" });
  }
});

export type ComparisonMode = z.infer<typeof comparisonModeSchema>;
export type ComparisonAxis = z.infer<typeof comparisonAxisSchema>;
export type ComparisonSimilarity = z.infer<typeof comparisonSimilaritySchema>;
export type ComparisonDifference = z.infer<typeof comparisonDifferenceSchema>;

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja-JP").replace(/[\s\p{P}\p{S}]+/gu, "");
}
