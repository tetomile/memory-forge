import { z } from "zod";
import { learningObjectTypeSchema } from "@/features/learning/schema";

export const ROUND_CASE_ID = "acute-chest-pain" as const;
export const ROUND_CASE_VERSION = "rounds-acute-chest-pain-v1" as const;
export const ROUND_EVALUATION_SCHEMA_VERSION = "round-evaluation-v1" as const;

export const roundModeSchema = z.enum(["live", "fallback"]);
export type RoundMode = z.infer<typeof roundModeSchema>;

export const roundPhaseIdSchema = z.enum([
  "initial-assessment",
  "safety-pause",
  "diagnostic-discrimination",
  "immediate-management",
  "synthesis",
]);
export type RoundPhaseId = z.infer<typeof roundPhaseIdSchema>;

export const roundConceptIdSchema = z.enum([
  "consider_aortic_dissection",
  "consider_acs",
  "assess_pulse_bp_difference",
  "obtain_12_lead_ecg",
  "measure_serial_troponin",
  "order_ct_aorta",
  "start_anti_impulse_therapy",
  "urgent_surgical_consult",
  "recognize_type_a_dissection",
]);
export type RoundConceptId = z.infer<typeof roundConceptIdSchema>;

export const roundActionTagSchema = z.enum([
  "names_aortic_dissection",
  "names_acs",
  "checks_pulses",
  "orders_ecg",
  "orders_troponin",
  "orders_ct_aorta",
  "starts_anti_impulse",
  "calls_aortic_surgery",
  "premature_antithrombotic",
  "prioritizes_safety",
]);
export type RoundActionTag = z.infer<typeof roundActionTagSchema>;

export const roundReviewSuggestionSchema = z.object({
  concept_id: roundConceptIdSchema,
  rationale: z.string().trim().min(1).max(240),
  evidence_ids: z.array(z.string().min(1).max(40)).min(1).max(3),
});

export const roundEvaluationSchema = z.object({
  recognized_concepts: z.array(roundConceptIdSchema).max(12),
  missing_concepts: z.array(roundConceptIdSchema).max(12),
  unsafe_assumptions: z.array(z.string().trim().min(1).max(240)).max(5),
  unsupported_claims: z.array(z.string().trim().min(1).max(240)).max(5),
  evidence_ids: z.array(z.string().min(1).max(40)).max(8),
  action_tags: z.array(roundActionTagSchema).max(10),
  confidence: z.number().min(0).max(1),
  feedback: z.string().trim().min(1).max(500),
  review_candidates: z.array(roundReviewSuggestionSchema).max(3),
});
export type RoundEvaluation = z.infer<typeof roundEvaluationSchema>;

export const roundRequestSchema = z.object({
  case_id: z.literal(ROUND_CASE_ID),
  phase_id: roundPhaseIdSchema,
  mode: roundModeSchema,
  session_id: z.uuid(),
  answer: z.string().trim().min(2).max(1_200),
});
export type RoundRequest = z.infer<typeof roundRequestSchema>;

export const roundEvidenceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  locator: z.string().min(1),
  excerpt: z.string().min(1),
  url: z.url(),
});
export type RoundEvidence = z.infer<typeof roundEvidenceSchema>;

export const publicRoundPhaseSchema = z.object({
  id: roundPhaseIdSchema,
  phaseNumber: z.number().int().min(1).max(5),
  label: z.string().min(1),
  patientUpdate: z.string().min(1),
  question: z.string().min(1),
  promptHint: z.string().min(1),
  demoAnswer: z.string().min(2).max(1_200),
});
export type PublicRoundPhase = z.infer<typeof publicRoundPhaseSchema>;

export const roundReviewCandidateSchema = z.object({
  id: z.string().min(1),
  conceptId: roundConceptIdSchema,
  conceptLabel: z.string().min(1),
  type: learningObjectTypeSchema,
  prompt: z.string().min(1).max(500),
  answer: z.string().min(1).max(500),
  explanation: z.string().min(1).max(800),
  rationale: z.string().min(1).max(240),
  evidence: z.array(roundEvidenceSchema).min(1).max(3),
});
export type RoundReviewCandidate = z.infer<typeof roundReviewCandidateSchema>;

export const roundApiResponseSchema = z.object({
  caseId: z.literal(ROUND_CASE_ID),
  caseVersion: z.literal(ROUND_CASE_VERSION),
  evaluationSchemaVersion: z.literal(ROUND_EVALUATION_SCHEMA_VERSION),
  phaseId: roundPhaseIdSchema,
  modeRequested: roundModeSchema,
  modeUsed: roundModeSchema,
  model: z.string().nullable(),
  evaluation: roundEvaluationSchema,
  recognized: z.array(z.object({ id: roundConceptIdSchema, label: z.string() })),
  missed: z.array(z.object({ id: roundConceptIdSchema, label: z.string() })),
  evidence: z.array(roundEvidenceSchema),
  reviewCandidates: z.array(roundReviewCandidateSchema).max(3),
  riskDelta: z.number().int().min(-40).max(40),
  nextPhase: publicRoundPhaseSchema.nullable(),
  completed: z.boolean(),
});
export type RoundApiResponse = z.infer<typeof roundApiResponseSchema>;
