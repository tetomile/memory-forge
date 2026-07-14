import type { LearningContentProvider } from "@/features/ai/provider";
import {
  LexicalLearningObjectDuplicateDetector,
  type LearningObjectDuplicateDetector,
} from "@/features/learning/detection";
import {
  parseAndGroundLearningObjects,
  parseLearningObjectValidation,
} from "@/features/learning/grounding";
import {
  normalizeLearningText,
  normalizePrompt,
  validateLearningObjectQuality,
  validationStatusForIssues,
  type LearningQualityIssue,
} from "@/features/learning/quality";
import {
  learningObjectCandidateSchema,
  type LearningObjectCandidate,
  type LearningObjectType,
  type RegenerationScope,
} from "@/features/learning/schema";
import type {
  ComparableLearningObject,
  ExistingLearningObject,
  LearningGenerationCheckpoint,
  LearningGenerationJob,
  LearningKnowledgeSource,
  LearningObjectDuplicateLink,
  PersistableLearningObject,
} from "@/features/learning/types";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import {
  createGenerationVersionSnapshot,
  type GenerationVersionContext,
} from "@/features/generation-versioning/schema";
import type { ComparisonMode } from "@/features/compare-contrast/schema";

export interface LearningObjectRepository {
  getKnowledgeSource(knowledgeItemId: string): Promise<LearningKnowledgeSource | null>;
  getOrCreateJob(knowledgeItemId: string): Promise<LearningGenerationJob>;
  getOrCreateCheckpoint(jobId: string, source: LearningKnowledgeSource, inputHash: string): Promise<LearningGenerationCheckpoint>;
  startCheckpoint(checkpointId: string): Promise<void>;
  completeCheckpoint(checkpointId: string, needsReview: boolean): Promise<void>;
  failCheckpoint(checkpointId: string, message: string): Promise<void>;
  updateJob(jobId: string, update: {
    status: "processing" | "completed" | "failed" | "needs_review";
    currentStep: string;
    progress: number;
    errorMessage: string | null;
  }): Promise<void>;
  refreshJobCounts(jobId: string): Promise<LearningGenerationJob>;
  replaceCheckpointObjects(checkpointId: string, objects: readonly PersistableLearningObject[]): Promise<void>;
  insertRegenerationCandidates(objects: readonly PersistableLearningObject[]): Promise<void>;
  getLearningObject(objectId: string): Promise<{ source: LearningKnowledgeSource; object: ExistingLearningObject } | null>;
  listComparableObjects(knowledgeItemId: string): Promise<ComparableLearningObject[]>;
  upsertDuplicateLinks(links: readonly LearningObjectDuplicateLink[]): Promise<void>;
  markNeedsReview(objectIds: readonly string[]): Promise<void>;
}

export type LearningObjectProcessingResult = {
  knowledgeItemId: string;
  jobId: string;
  checkpointId: string;
  status: "completed" | "needs_review";
  progress: number;
  generatedCount: number;
  learningObjectIds: string[];
};

export class LearningObjectPipelineError extends Error {
  constructor(
    message: string,
    readonly step: string,
    readonly knowledgeItemId: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "LearningObjectPipelineError";
  }
}

export async function processLearningObjectForKnowledgeItem(input: {
  knowledgeItemId: string;
  repository: LearningObjectRepository;
  provider: LearningContentProvider;
  detector?: LearningObjectDuplicateDetector;
  idFactory?: () => string;
  forceType?: LearningObjectType;
  causeEffectDirection?: CauseEffectDirection;
  comparisonMode?: ComparisonMode;
  generationVersionContext?: GenerationVersionContext;
}): Promise<LearningObjectProcessingResult> {
  const source = await requireApprovedSource(input.repository, input.knowledgeItemId);
  const job = await input.repository.getOrCreateJob(source.id);
  const inputHash = hashKnowledgeSource(source);
  const checkpoint = await input.repository.getOrCreateCheckpoint(job.id, source, inputHash);
  if (checkpoint.inputHash !== inputHash) {
    throw new LearningObjectPipelineError(
      "Knowledge Itemが生成開始後に変更されました。既存問題を保護するため自動上書きしません",
      "loading_knowledge_item",
      source.id,
    );
  }
  if (checkpoint.status === "completed" || checkpoint.status === "needs_review") {
    return {
      knowledgeItemId: source.id,
      jobId: job.id,
      checkpointId: checkpoint.id,
      status: checkpoint.status,
      progress: 100,
      generatedCount: 0,
      learningObjectIds: [],
    };
  }

  await input.repository.startCheckpoint(checkpoint.id);
  let step = "generating_learning_objects";
  try {
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 15,
      errorMessage: null,
    });
    const candidates = await generateGroundedCandidates({
      provider: input.provider,
      source,
      purpose: "initial",
      ...(input.forceType ? { forceType: input.forceType } : {}),
      ...(input.causeEffectDirection ? { causeEffectDirection: input.causeEffectDirection } : {}),
      ...(input.comparisonMode ? { comparisonMode: input.comparisonMode } : {}),
    });
    step = "validating_learning_objects";
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: step,
      progress: 55,
      errorMessage: null,
    });
    const validations = await validateCandidates(input.provider, source, candidates);
    const objects = materializeCandidates({
      source,
      candidates,
      validations,
      generationItemId: checkpoint.id,
      idFactory: input.idFactory ?? (() => crypto.randomUUID()),
      regenerationOfId: null,
      regenerationScope: null,
      isRegenerationCandidate: false,
      generationVersionContext: input.generationVersionContext ?? defaultGenerationVersionContext(),
    });
    step = "persisting_learning_objects";
    await input.repository.replaceCheckpointObjects(checkpoint.id, objects);
    const duplicateCount = await detectAndPersistDuplicates(
      input.repository,
      source.id,
      input.detector ?? new LexicalLearningObjectDuplicateDetector(),
    );
    const needsReview = duplicateCount > 0 || objects.some((object) => object.status === "needs_review");
    await input.repository.completeCheckpoint(checkpoint.id, needsReview);
    const refreshed = await input.repository.refreshJobCounts(job.id);
    const finalStatus = refreshed.failedItems > 0 || needsReview ? "needs_review" as const : "completed" as const;
    await input.repository.updateJob(job.id, {
      status: finalStatus,
      currentStep: "finalizing_learning_objects",
      progress: 100,
      errorMessage: finalStatus === "needs_review" ? "確認が必要な生成問題があります" : null,
    });
    return {
      knowledgeItemId: source.id,
      jobId: job.id,
      checkpointId: checkpoint.id,
      status: finalStatus,
      progress: 100,
      generatedCount: objects.length,
      learningObjectIds: objects.map((object) => object.id),
    };
  } catch (error: unknown) {
    const message = userSafeLearningError(error);
    await input.repository.failCheckpoint(checkpoint.id, message);
    await input.repository.refreshJobCounts(job.id);
    await input.repository.updateJob(job.id, {
      status: "failed",
      currentStep: step,
      progress: 0,
      errorMessage: message,
    });
    throw new LearningObjectPipelineError(message, step, source.id, { cause: error });
  }
}

export async function regenerateLearningObjectCandidate(input: {
  objectId: string;
  scope: Exclude<RegenerationScope, "knowledge_item">;
  generationVersionContext?: GenerationVersionContext;
  repository: LearningObjectRepository;
  provider: LearningContentProvider;
  idFactory?: () => string;
}): Promise<string> {
  const context = await input.repository.getLearningObject(input.objectId);
  if (!context) throw new LearningObjectPipelineError("問題が見つかりません", "regenerating_learning_object", input.objectId);
  const forceType = input.scope === "force_atomic_qa"
    ? "atomic_qa" as const
    : input.scope === "force_cloze" ? "cloze" as const
      : input.scope === "force_cause_effect" ? "cause_effect" as const
        : input.scope === "force_compare_contrast" ? "compare_contrast" as const : undefined;
  const raw = await input.provider.regenerateLearningObject({
    source: context.source,
    existing: context.object,
    scope: input.scope,
    ...(forceType ? { forceType } : {}),
  });
  const candidates = parseAndGroundLearningObjects(raw, context.source).map((candidate) =>
    learningObjectCandidateSchema.parse(preserveRegenerationScope(candidate, context.object, input.scope)),
  );
  if (forceType && candidates.some((candidate) => candidate.type !== forceType)) {
    throw new LearningObjectPipelineError("指定した問題形式で再生成できませんでした", "regenerating_learning_object", context.source.id);
  }
  if (candidates.length !== 1) {
    throw new LearningObjectPipelineError("1問再生成は1件の候補だけを返す必要があります", "regenerating_learning_object", context.source.id);
  }
  const validations = await validateCandidates(input.provider, context.source, candidates);
  const objects = materializeCandidates({
    source: context.source,
    candidates,
    validations,
    generationItemId: null,
    idFactory: input.idFactory ?? (() => crypto.randomUUID()),
    regenerationOfId: context.object.id,
    regenerationScope: input.scope,
    isRegenerationCandidate: true,
    generationVersionContext: input.generationVersionContext ?? defaultGenerationVersionContext(),
  });
  await input.repository.insertRegenerationCandidates(objects);
  return objects[0]?.id ?? "";
}

export async function regenerateKnowledgeItemCandidates(input: {
  knowledgeItemId: string;
  forceType?: LearningObjectType;
  causeEffectDirection?: CauseEffectDirection;
  comparisonMode?: ComparisonMode;
  generationVersionContext?: GenerationVersionContext;
  repository: LearningObjectRepository;
  provider: LearningContentProvider;
  idFactory?: () => string;
}): Promise<string[]> {
  const source = await requireApprovedSource(input.repository, input.knowledgeItemId);
  const candidates = await generateGroundedCandidates({
    provider: input.provider,
    source,
    purpose: "knowledge_item_regeneration",
    ...(input.forceType ? { forceType: input.forceType } : {}),
    ...(input.causeEffectDirection ? { causeEffectDirection: input.causeEffectDirection } : {}),
    ...(input.comparisonMode ? { comparisonMode: input.comparisonMode } : {}),
  });
  const validations = await validateCandidates(input.provider, source, candidates);
  const objects = materializeCandidates({
    source,
    candidates,
    validations,
    generationItemId: null,
    idFactory: input.idFactory ?? (() => crypto.randomUUID()),
    regenerationOfId: null,
    regenerationScope: "knowledge_item",
    isRegenerationCandidate: true,
    generationVersionContext: input.generationVersionContext ?? defaultGenerationVersionContext(),
  });
  await input.repository.insertRegenerationCandidates(objects);
  return objects.map((object) => object.id);
}

async function requireApprovedSource(
  repository: LearningObjectRepository,
  knowledgeItemId: string,
): Promise<LearningKnowledgeSource> {
  const source = await repository.getKnowledgeSource(knowledgeItemId);
  if (!source) throw new LearningObjectPipelineError("Knowledge Itemが見つかりません", "loading_knowledge_item", knowledgeItemId);
  if (source.status !== "approved") {
    throw new LearningObjectPipelineError("確認済みKnowledge Itemだけ問題を生成できます", "loading_knowledge_item", knowledgeItemId);
  }
  return source;
}

async function generateGroundedCandidates(input: {
  provider: LearningContentProvider;
  source: LearningKnowledgeSource;
  purpose: "initial" | "knowledge_item_regeneration";
  forceType?: LearningObjectType;
  causeEffectDirection?: CauseEffectDirection;
  comparisonMode?: ComparisonMode;
}): Promise<LearningObjectCandidate[]> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await input.provider.generateLearningObjects({
      source: input.source,
      purpose: input.purpose,
      ...(input.forceType ? { forceType: input.forceType } : {}),
      ...(input.causeEffectDirection ? { causeEffectDirection: input.causeEffectDirection } : {}),
      ...(input.comparisonMode ? { comparisonMode: input.comparisonMode } : {}),
    });
    try {
      const candidates = parseAndGroundLearningObjects(raw, input.source);
      if (input.forceType && candidates.some((candidate) => candidate.type !== input.forceType)) {
        throw new Error("指定した問題形式と構造化出力が一致しません");
      }
      if (input.forceType === "cause_effect" && input.causeEffectDirection
        && candidates.some((candidate) => candidate.direction !== input.causeEffectDirection)) {
        throw new Error("指定したCause/Effect方向と構造化出力が一致しません");
      }
      if (input.forceType === "compare_contrast" && input.comparisonMode
        && candidates.some((candidate) => candidate.comparisonMode !== input.comparisonMode)) {
        throw new Error("指定したCompare/Contrast modeと構造化出力が一致しません");
      }
      return candidates;
    } catch (error: unknown) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("Learning Objectの構造化出力を検証できませんでした");
}

async function validateCandidates(
  provider: LearningContentProvider,
  source: LearningKnowledgeSource,
  candidates: readonly LearningObjectCandidate[],
) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await provider.validateLearningObjects({ source, candidates });
    try {
      return parseLearningObjectValidation(raw, candidates);
    } catch (error: unknown) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("Learning Object品質検証を解析できませんでした");
}

function materializeCandidates(input: {
  source: LearningKnowledgeSource;
  candidates: readonly LearningObjectCandidate[];
  validations: ReturnType<typeof parseLearningObjectValidation>;
  generationItemId: string | null;
  idFactory: () => string;
  regenerationOfId: string | null;
  regenerationScope: RegenerationScope | null;
  isRegenerationCandidate: boolean;
  generationVersionContext: GenerationVersionContext;
}): PersistableLearningObject[] {
  const validationById = new Map(input.validations.results.map((result) => [result.localId, result]));
  const now = new Date().toISOString();
  return input.candidates.map((candidate) => {
    const providerValidation = validationById.get(candidate.localId);
    const deterministicIssues = validateLearningObjectQuality(candidate, input.source);
    const providerIssues: LearningQualityIssue[] = (providerValidation?.issues ?? []).map((message) => ({
      code: "provider_quality_issue",
      severity: providerValidation?.verdict === "rejected" ? "reject" : "review",
      message,
    }));
    const issues = dedupeIssues([...deterministicIssues, ...providerIssues]);
    const deterministicStatus = validationStatusForIssues(issues);
    const validationStatus = providerValidation?.verdict === "rejected"
      ? "rejected" as const
      : providerValidation?.verdict === "needs_review" && deterministicStatus === "valid"
        ? "needs_review" as const
        : deterministicStatus;
    const status = validationStatus === "valid" && !input.isRegenerationCandidate
      ? "draft" as const
      : "needs_review" as const;
    return {
      id: input.idFactory(),
      knowledgeItemId: input.source.id,
      generationItemId: input.generationItemId,
      providerItemKey: candidate.localId,
      type: candidate.type,
      schemaVersion: candidate.schemaVersion,
      direction: candidate.direction,
      cause: candidate.cause,
      effect: candidate.effect,
      comparisonMode: candidate.comparisonMode,
      subjectA: candidate.subjectA,
      subjectB: candidate.subjectB,
      comparisonAxes: candidate.comparisonAxes,
      expectedSimilarities: candidate.expectedSimilarities,
      expectedDifferences: candidate.expectedDifferences,
      generationProvenance: createGenerationVersionSnapshot(candidate.type, input.generationVersionContext),
      prompt: candidate.prompt,
      normalizedPrompt: normalizePrompt(candidate.prompt),
      answer: candidate.answer,
      normalizedAnswer: normalizeLearningText(candidate.answer),
      acceptedAnswers: candidate.acceptedAnswers,
      explanation: candidate.explanation,
      hint: candidate.hint,
      misconception: candidate.misconception,
      importance: candidate.importance,
      estimatedDifficulty: candidate.estimatedDifficulty,
      aiConfidence: candidate.aiConfidence,
      validationStatus,
      validationIssues: issues.map((issue) => `${issue.code}: ${issue.message}`),
      sourceDocumentId: input.source.sourceDocumentId,
      sourcePageStart: input.source.sourcePageStart,
      sourcePageEnd: input.source.sourcePageEnd,
      sourceExcerpt: input.source.sourceExcerpt,
      sourceChunkIds: [...input.source.sourceChunkIds],
      status,
      userEdited: false,
      regenerationOfId: input.regenerationOfId,
      regenerationScope: input.regenerationScope,
      isRegenerationCandidate: input.isRegenerationCandidate,
      generatedAt: now,
    };
  });
}

async function detectAndPersistDuplicates(
  repository: LearningObjectRepository,
  knowledgeItemId: string,
  detector: LearningObjectDuplicateDetector,
): Promise<number> {
  const links = detector.detect(await repository.listComparableObjects(knowledgeItemId));
  await repository.upsertDuplicateLinks(links);
  await repository.markNeedsReview([...new Set(links.flatMap((link) => [link.objectAId, link.objectBId]))]);
  return links.length;
}

function hashKnowledgeSource(source: LearningKnowledgeSource): string {
  const value = [
    source.id,
    source.updatedAt ?? "",
    source.title,
    source.description,
    source.sourceDocumentId,
    source.sourcePageStart,
    source.sourcePageEnd,
    source.sourceExcerpt,
    ...source.sourceChunkIds,
  ].join("\u001f");
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `lo-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function dedupeIssues(issues: readonly LearningQualityIssue[]): LearningQualityIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.code}:${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function preserveRegenerationScope(
  candidate: LearningObjectCandidate,
  existing: ExistingLearningObject,
  scope: Exclude<RegenerationScope, "knowledge_item">,
): LearningObjectCandidate {
  if (scope === "prompt_only") {
    return {
      ...candidate,
      type: existing.type,
      schemaVersion: existing.schemaVersion ?? "learning-object-v1",
      direction: existing.direction ?? null,
      cause: existing.cause ?? null,
      effect: existing.effect ?? null,
      comparisonMode: existing.comparisonMode ?? null,
      subjectA: existing.subjectA ?? null,
      subjectB: existing.subjectB ?? null,
      comparisonAxes: existing.comparisonAxes ?? [],
      expectedSimilarities: existing.expectedSimilarities ?? [],
      expectedDifferences: existing.expectedDifferences ?? [],
      answer: existing.answer,
      acceptedAnswers: existing.acceptedAnswers,
      explanation: existing.explanation,
      hint: existing.hint,
      misconception: existing.misconception,
      importance: existing.importance,
      estimatedDifficulty: existing.estimatedDifficulty,
    };
  }
  if (scope === "explanation_only") {
    return {
      ...candidate,
      type: existing.type,
      schemaVersion: existing.schemaVersion ?? "learning-object-v1",
      direction: existing.direction ?? null,
      cause: existing.cause ?? null,
      effect: existing.effect ?? null,
      comparisonMode: existing.comparisonMode ?? null,
      subjectA: existing.subjectA ?? null,
      subjectB: existing.subjectB ?? null,
      comparisonAxes: existing.comparisonAxes ?? [],
      expectedSimilarities: existing.expectedSimilarities ?? [],
      expectedDifferences: existing.expectedDifferences ?? [],
      prompt: existing.prompt,
      answer: existing.answer,
      acceptedAnswers: existing.acceptedAnswers,
      hint: existing.hint,
      misconception: existing.misconception,
      importance: existing.importance,
      estimatedDifficulty: existing.estimatedDifficulty,
    };
  }
  return candidate;
}

function defaultGenerationVersionContext(): GenerationVersionContext {
  return {
    provider: "unspecified",
    model: "unspecified",
    routerVersion: null,
    taxonomyVersion: null,
    routeDecisionId: null,
  };
}

function userSafeLearningError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.slice(0, 500);
  return "Learning Object処理中に予期しないエラーが発生しました";
}
