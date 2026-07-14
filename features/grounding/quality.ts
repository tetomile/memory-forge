import { z } from "zod";
import { normalizeLearningText } from "@/features/learning/quality";
import { learningObjectStatusSchema, learningObjectValidationStatusSchema } from "@/features/learning/schema";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import { detectCausalEvidence, expectedCauseEffectAnswer, hasExplicitCausalLink, hasLexicalSupport } from "@/features/cause-effect/validation";

export const groundingStatusSchema = z.enum([
  "grounded",
  "weak_evidence",
  "ambiguous_answer",
  "page_mismatch",
  "missing_source",
  "duplicate_candidate",
  "answer_leak",
  "needs_human_review",
]);

export const groundingQualityFlagSchema = z.enum([
  "missing_source_document",
  "missing_source_chunk",
  "chunk_document_mismatch",
  "invalid_page_range",
  "excerpt_mismatch",
  "answer_not_supported",
  "ambiguous_accepted_answers",
  "answer_leak",
  "duplicate_candidate",
  "validation_failed",
  "unapproved",
  "user_edited_after_check",
  "missing_cause_support",
  "missing_effect_support",
  "missing_causal_support",
  "ambiguous_causal_direction",
  "association_not_causation",
  "multiple_causal_claims",
]);

export type GroundingQualityFlag = z.infer<typeof groundingQualityFlagSchema>;
export type GroundingStatus = z.infer<typeof groundingStatusSchema>;

export type GroundingInput = {
  sourceDocumentId: string;
  sourceDocument: { id: string; pageCount: number | null } | null;
  sourceChunkIds: readonly string[];
  sourceChunks: readonly { id: string; documentId: string; pageStart: number; pageEnd: number; rawContent: string }[];
  sourcePageStart: number;
  sourcePageEnd: number;
  sourceExcerpt: string;
  prompt: string;
  answer: string;
  acceptedAnswers: readonly string[];
  validationStatus: z.infer<typeof learningObjectValidationStatusSchema>;
  status: z.infer<typeof learningObjectStatusSchema>;
  duplicateCandidate: boolean;
  userEditedAfterCheck: boolean;
  type?: "atomic_qa" | "cloze" | "cause_effect";
  direction?: CauseEffectDirection | null;
  cause?: string | null;
  effect?: string | null;
};

export type GroundingResult = {
  qualityFlags: GroundingQualityFlag[];
  groundingStatus: GroundingStatus;
};

const STATUS_PRIORITY: ReadonlyArray<{ flags: readonly GroundingQualityFlag[]; status: GroundingStatus }> = [
  { flags: ["missing_source_document", "missing_source_chunk"], status: "missing_source" },
  { flags: ["chunk_document_mismatch", "invalid_page_range"], status: "page_mismatch" },
  { flags: ["answer_leak"], status: "answer_leak" },
  { flags: ["ambiguous_accepted_answers", "ambiguous_causal_direction"], status: "ambiguous_answer" },
  { flags: ["duplicate_candidate"], status: "duplicate_candidate" },
  { flags: ["excerpt_mismatch", "answer_not_supported", "missing_cause_support", "missing_effect_support", "missing_causal_support", "association_not_causation", "multiple_causal_claims"], status: "weak_evidence" },
  { flags: ["validation_failed", "unapproved", "user_edited_after_check"], status: "needs_human_review" },
];

export function evaluateGrounding(input: GroundingInput): GroundingResult {
  const flags = new Set<GroundingQualityFlag>();
  if (!input.sourceDocument || input.sourceDocument.id !== input.sourceDocumentId) flags.add("missing_source_document");
  const chunksById = new Map(input.sourceChunks.map((chunk) => [chunk.id, chunk]));
  const sourceChunks = input.sourceChunkIds.flatMap((id) => {
    const chunk = chunksById.get(id);
    return chunk ? [chunk] : [];
  });
  if (input.sourceChunkIds.length === 0 || sourceChunks.length !== new Set(input.sourceChunkIds).size) flags.add("missing_source_chunk");
  if (sourceChunks.some((chunk) => chunk.documentId !== input.sourceDocumentId)) flags.add("chunk_document_mismatch");
  if (input.sourcePageStart <= 0 || input.sourcePageEnd < input.sourcePageStart
    || (input.sourceDocument?.pageCount !== null && input.sourceDocument?.pageCount !== undefined && input.sourcePageEnd > input.sourceDocument.pageCount)
    || sourceChunks.some((chunk) => chunk.pageStart < input.sourcePageStart || chunk.pageEnd > input.sourcePageEnd)) {
    flags.add("invalid_page_range");
  }

  const evidence = normalizeLearningText(sourceChunks.map((chunk) => chunk.rawContent).join("\n"));
  const excerpt = normalizeLearningText(input.sourceExcerpt);
  if (!excerpt || !evidence.includes(excerpt)) flags.add("excerpt_mismatch");
  const answerSupported = lexicalSupport(evidence, input.answer);
  const acceptedSupport = input.acceptedAnswers.map((answer) => lexicalSupport(evidence, answer));
  if (!answerSupported && !acceptedSupport.some(Boolean)) flags.add("answer_not_supported");
  if (acceptedSupport.some((supported) => !supported)) flags.add("ambiguous_accepted_answers");
  if (containsAnswer(input.prompt, input.answer) || input.acceptedAnswers.some((answer) => containsAnswer(input.prompt, answer))) flags.add("answer_leak");
  if (input.duplicateCandidate) flags.add("duplicate_candidate");
  if (input.validationStatus !== "valid") flags.add("validation_failed");
  if (input.status !== "approved") flags.add("unapproved");
  if (input.userEditedAfterCheck) flags.add("user_edited_after_check");
  if (input.type === "cause_effect") {
    const causal = detectCausalEvidence(input.sourceExcerpt);
    if (!input.cause || !hasLexicalSupport(evidence, input.cause)) flags.add("missing_cause_support");
    if (!input.effect || !hasLexicalSupport(evidence, input.effect)) flags.add("missing_effect_support");
    if (causal.status === "missing" || !input.cause || !input.effect || !hasExplicitCausalLink(input.sourceExcerpt, input.cause, input.effect)) flags.add("missing_causal_support");
    if (causal.status === "ambiguous" || !input.direction) flags.add("ambiguous_causal_direction");
    if (causal.status === "association_only") flags.add("association_not_causation");
    if (causal.status === "multiple") flags.add("multiple_causal_claims");
    if (input.direction && input.cause && input.effect
      && normalizeLearningText(input.answer) !== normalizeLearningText(expectedCauseEffectAnswer(input.direction, input.cause, input.effect))) {
      flags.add("ambiguous_causal_direction");
    }
  }

  const qualityFlags = [...flags].sort();
  return { qualityFlags, groundingStatus: deriveGroundingStatus(qualityFlags) };
}

export function deriveGroundingStatus(flags: readonly GroundingQualityFlag[]): GroundingStatus {
  for (const rule of STATUS_PRIORITY) {
    if (rule.flags.some((flag) => flags.includes(flag))) return rule.status;
  }
  return "grounded";
}

export function groundingStatusLabel(status: GroundingStatus): string {
  return {
    grounded: "教材内に明確な根拠があります",
    weak_evidence: "根拠文章内で答えを十分に確認できません",
    ambiguous_answer: "答えが複数解釈できるため確認が必要です",
    page_mismatch: "ページ情報と元チャンクが一致しません",
    missing_source: "元PDFまたは根拠チャンクが見つかりません",
    duplicate_candidate: "重複候補のため確認が必要です",
    answer_leak: "問題文に答えが含まれている可能性があります",
    needs_human_review: "編集後または未確認のため再検証が必要です",
  }[status];
}

export function groundingQualityFlagLabel(flag: GroundingQualityFlag): string {
  return {
    missing_source_document: "元PDFが見つかりません",
    missing_source_chunk: "根拠チャンクが見つかりません",
    chunk_document_mismatch: "根拠チャンクとPDFの対応が一致しません",
    invalid_page_range: "ページ範囲が不正です",
    excerpt_mismatch: "根拠文章が元チャンクと一致しません",
    answer_not_supported: "答えを根拠文章で確認できません",
    ambiguous_accepted_answers: "許容解答の根拠に曖昧さがあります",
    answer_leak: "問題文に答えが含まれている可能性があります",
    duplicate_candidate: "重複候補です",
    validation_failed: "問題の検証が完了していません",
    unapproved: "ユーザー承認前です",
    user_edited_after_check: "編集後のため再検証が必要です",
    missing_cause_support: "原因を根拠文章で確認できません",
    missing_effect_support: "結果を根拠文章で確認できません",
    missing_causal_support: "因果関係を根拠文章で確認できません",
    ambiguous_causal_direction: "因果方向が曖昧です",
    association_not_causation: "関連・相関だけで因果は確認できません",
    multiple_causal_claims: "複数の因果関係が混在しています",
  }[flag];
}

function containsAnswer(prompt: string, answer: string): boolean {
  const normalizedAnswer = normalizeLearningText(answer);
  return normalizedAnswer.length >= 2 && normalizeLearningText(prompt).includes(normalizedAnswer);
}

function lexicalSupport(evidence: string, answer: string): boolean {
  const normalizedAnswer = normalizeLearningText(answer);
  if (!normalizedAnswer) return false;
  if (evidence.includes(normalizedAnswer)) return true;
  if (normalizedAnswer.length < 3) return false;
  const grams = new Set<string>();
  for (let index = 0; index < normalizedAnswer.length - 1; index += 1) grams.add(normalizedAnswer.slice(index, index + 2));
  const matching = [...grams].filter((gram) => evidence.includes(gram)).length;
  return grams.size > 0 && matching / grams.size >= 0.8;
}
