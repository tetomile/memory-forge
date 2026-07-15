import type {
  KnowledgeExtractionInput,
  LearningContentProvider,
} from "@/features/ai/provider";
import type { LearningMode } from "@/features/course-profile/schema";
import { buildKnowledgeBatches } from "@/features/knowledge/batching";
import {
  LexicalKnowledgeCandidateDetector,
  normalizeKnowledgeTitle,
  type KnowledgeCandidateDetector,
} from "@/features/knowledge/detection";
import {
  classifyMedicalKnowledgeItem,
  type AutomaticMedicalTaxonomyLabeling,
} from "@/features/medical-taxonomy/automatic-label";
import {
  LOW_CONFIDENCE_THRESHOLD,
  parseAndGroundKnowledgeOutput,
} from "@/features/knowledge/grounding";
import {
  resolveHierarchyParents,
  type KnowledgeParentUpdate,
} from "@/features/knowledge/hierarchy";
import type { KnowledgeExtractionCandidate } from "@/features/knowledge/schema";
import type {
  ComparableKnowledgeItem,
  KnowledgeBatch,
  KnowledgeBatchSnapshot,
  KnowledgeCandidateLink,
  KnowledgeJobSnapshot,
  KnowledgeSourceChunk,
  PersistableKnowledgeItem,
} from "@/features/knowledge/types";

export type KnowledgeDocumentContext = {
  id: string;
  courseId: string;
  courseTitle: string;
  subject: string;
  learningMode: LearningMode;
  filename: string;
  extractionStatus: string;
  ocrStatus: string;
};

type KnowledgeExtractionProvider = Pick<LearningContentProvider, "extractKnowledgeItems">;

export type KnowledgeBatchInsert = {
  jobId: string;
  courseId: string;
  documentId: string;
  batchIndex: number;
  inputHash: string;
  chunkIds: readonly string[];
  pageStart: number;
  pageEnd: number;
};

export interface KnowledgeProcessingRepository {
  getDocument(documentId: string): Promise<KnowledgeDocumentContext | null>;
  getDocumentChunks(documentId: string): Promise<KnowledgeSourceChunk[]>;
  getOrCreateJob(documentId: string): Promise<KnowledgeJobSnapshot>;
  startJob(jobId: string, step: string): Promise<void>;
  updateJob(jobId: string, update: {
    status: "processing" | "completed" | "failed" | "needs_review";
    currentStep: string;
    progress: number;
    errorMessage: string | null;
  }): Promise<void>;
  ensureBatches(batches: readonly KnowledgeBatchInsert[]): Promise<void>;
  listBatches(jobId: string): Promise<KnowledgeBatchSnapshot[]>;
  startBatch(batchId: string): Promise<void>;
  completeBatch(batchId: string): Promise<void>;
  failBatch(batchId: string, message: string): Promise<void>;
  replaceBatchItems(batchId: string, items: readonly PersistableKnowledgeItem[]): Promise<void>;
  persistAutomaticMedicalTaxonomy(input: readonly {
    knowledgeItemId: string;
    labeling: AutomaticMedicalTaxonomyLabeling;
  }[]): Promise<void>;
  listCourseItems(courseId: string): Promise<ComparableKnowledgeItem[]>;
  upsertCandidateLinks(links: readonly KnowledgeCandidateLink[]): Promise<void>;
  markItemsNeedsReview(itemIds: readonly string[]): Promise<void>;
  updateParentLinks(updates: readonly KnowledgeParentUpdate[]): Promise<void>;
}

export type KnowledgeProcessingResult = {
  documentId: string;
  jobId: string;
  status: "processing" | "completed" | "needs_review";
  progress: number;
  completedBatches: number;
  totalBatches: number;
  processedBatchIndex: number | null;
};

export class KnowledgePipelineError extends Error {
  constructor(
    message: string,
    readonly step: string,
    readonly batchIndex: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "KnowledgePipelineError";
  }
}

export async function processKnowledgeDocument(input: {
  documentId: string;
  repository: KnowledgeProcessingRepository;
  provider: KnowledgeExtractionProvider;
  detector?: KnowledgeCandidateDetector;
  idFactory?: () => string;
}): Promise<KnowledgeProcessingResult> {
  const makeId = input.idFactory ?? (() => crypto.randomUUID());
  const document = await input.repository.getDocument(input.documentId);
  if (!document) throw new KnowledgePipelineError("PDFが見つかりません", "loading_chunks", null);
  if (document.extractionStatus !== "completed" || document.ocrStatus === "required") {
    throw new KnowledgePipelineError(
      "ページテキスト抽出が完了したPDFだけKnowledge Itemを生成できます",
      "loading_chunks",
      null,
    );
  }

  const chunks = await input.repository.getDocumentChunks(document.id);
  const computedBatches = buildKnowledgeBatches(chunks);
  if (computedBatches.length === 0) {
    throw new KnowledgePipelineError("Knowledge Itemへ変換できる本文がありません", "loading_chunks", null);
  }

  const job = await input.repository.getOrCreateJob(document.id);
  if (job.status === "completed" || job.status === "needs_review") {
    const savedBatches = await input.repository.listBatches(job.id);
    return {
      documentId: document.id,
      jobId: job.id,
      status: job.status,
      progress: 100,
      completedBatches: savedBatches.filter((batch) => batch.status === "completed").length,
      totalBatches: savedBatches.length,
      processedBatchIndex: null,
    };
  }

  await input.repository.ensureBatches(computedBatches.map((batch) => ({
    jobId: job.id,
    courseId: document.courseId,
    documentId: document.id,
    batchIndex: batch.batchIndex,
    inputHash: batch.inputHash,
    chunkIds: batch.chunkIds,
    pageStart: batch.pageStart,
    pageEnd: batch.pageEnd,
  })));
  let savedBatches = await input.repository.listBatches(job.id);
  validateBatchCheckpoints(computedBatches, savedBatches);

  if (job.status !== "processing") {
    await input.repository.startJob(job.id, "loading_chunks");
  }

  const nextBatch = savedBatches.find((batch) => batch.status !== "completed");
  if (nextBatch) {
    const batch = computedBatches[nextBatch.batchIndex];
    if (!batch) throw new KnowledgePipelineError("保存されたbatch番号が不正です", "loading_chunks", nextBatch.batchIndex);
    await processSingleBatch({
      document,
      jobId: job.id,
      batch,
      savedBatch: nextBatch,
      provider: input.provider,
      repository: input.repository,
      makeId,
      totalBatches: computedBatches.length,
    });
    savedBatches = await input.repository.listBatches(job.id);
    const completed = savedBatches.filter((candidate) => candidate.status === "completed").length;
    const progress = Math.min(90, Math.round((completed / savedBatches.length) * 85) + 5);
    await input.repository.updateJob(job.id, {
      status: "processing",
      currentStep: "extracting_knowledge",
      progress,
      errorMessage: null,
    });
    return {
      documentId: document.id,
      jobId: job.id,
      status: "processing",
      progress,
      completedBatches: completed,
      totalBatches: savedBatches.length,
      processedBatchIndex: batch.batchIndex,
    };
  }

  return finalizeKnowledgeDocument({
    document,
    jobId: job.id,
    repository: input.repository,
    detector: input.detector ?? new LexicalKnowledgeCandidateDetector(),
    totalBatches: savedBatches.length,
  });
}

async function processSingleBatch(input: {
  document: KnowledgeDocumentContext;
  jobId: string;
  batch: KnowledgeBatch;
  savedBatch: KnowledgeBatchSnapshot;
  provider: KnowledgeExtractionProvider;
  repository: KnowledgeProcessingRepository;
  makeId: () => string;
  totalBatches: number;
}): Promise<void> {
  let step = "extracting_knowledge";
  await input.repository.startBatch(input.savedBatch.id);
  try {
    await input.repository.updateJob(input.jobId, {
      status: "processing",
      currentStep: step,
      progress: Math.max(5, Math.round((input.batch.batchIndex / Math.max(1, input.totalBatches)) * 80) + 5),
      errorMessage: null,
    });

    const providerInput: KnowledgeExtractionInput = {
      documentId: input.document.id,
      filename: input.document.filename,
      courseTitle: input.document.courseTitle,
      subject: input.document.subject,
      batch: input.batch,
    };
    let grounded: KnowledgeExtractionCandidate[] | null = null;
    let validationError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const rawOutput = await input.provider.extractKnowledgeItems(providerInput);
      step = "validating_output";
      try {
        grounded = parseAndGroundKnowledgeOutput(rawOutput, input.batch);
        break;
      } catch (error: unknown) {
        validationError = error;
      }
    }
    if (!grounded) throw validationError ?? new Error("Knowledge Item出力を検証できませんでした");

    step = "persisting_items";
    await input.repository.updateJob(input.jobId, {
      status: "processing",
      currentStep: step,
      progress: 85,
      errorMessage: null,
    });
    const items = materializeItems({
      candidates: grounded,
      batchId: input.savedBatch.id,
      document: input.document,
      makeId: input.makeId,
    });
    await input.repository.replaceBatchItems(input.savedBatch.id, items);
    if (input.document.learningMode === "medicine") {
      await input.repository.persistAutomaticMedicalTaxonomy(items.map((item) => ({
        knowledgeItemId: item.id,
        labeling: classifyMedicalKnowledgeItem({
          title: item.title,
          description: item.description,
          sourceExcerpt: item.sourceExcerpt,
          subjectHint: input.document.subject,
        }),
      })));
    }
    await input.repository.completeBatch(input.savedBatch.id);
  } catch (error: unknown) {
    const message = userSafeKnowledgeError(error);
    await input.repository.failBatch(input.savedBatch.id, message);
    await input.repository.updateJob(input.jobId, {
      status: "failed",
      currentStep: step,
      progress: 0,
      errorMessage: message,
    });
    throw new KnowledgePipelineError(message, step, input.batch.batchIndex, { cause: error });
  }
}

async function finalizeKnowledgeDocument(input: {
  document: KnowledgeDocumentContext;
  jobId: string;
  repository: KnowledgeProcessingRepository;
  detector: KnowledgeCandidateDetector;
  totalBatches: number;
}): Promise<KnowledgeProcessingResult> {
  try {
    await input.repository.updateJob(input.jobId, {
      status: "processing",
      currentStep: "detecting_candidates",
      progress: 92,
      errorMessage: null,
    });
    let items = await input.repository.listCourseItems(input.document.courseId);
    const links = input.detector.detect(items);
    await input.repository.upsertCandidateLinks(links);
    const linkedItemIds = [...new Set(links.flatMap((link) => [link.itemAId, link.itemBId]))];
    await input.repository.markItemsNeedsReview(linkedItemIds);

    await input.repository.updateJob(input.jobId, {
      status: "processing",
      currentStep: "linking_hierarchy",
      progress: 97,
      errorMessage: null,
    });
    items = await input.repository.listCourseItems(input.document.courseId);
    await input.repository.updateParentLinks(resolveHierarchyParents(items));

    const hasReview = links.length > 0 || items.some((item) => item.status === "needs_review");
    const finalStatus = hasReview ? "needs_review" as const : "completed" as const;
    await input.repository.updateJob(input.jobId, {
      status: finalStatus,
      currentStep: "finalizing_knowledge",
      progress: 100,
      errorMessage: hasReview ? "確認が必要なKnowledge Item候補があります" : null,
    });
    return {
      documentId: input.document.id,
      jobId: input.jobId,
      status: finalStatus,
      progress: 100,
      completedBatches: input.totalBatches,
      totalBatches: input.totalBatches,
      processedBatchIndex: null,
    };
  } catch (error: unknown) {
    const message = userSafeKnowledgeError(error);
    await input.repository.updateJob(input.jobId, {
      status: "failed",
      currentStep: "detecting_candidates",
      progress: 90,
      errorMessage: message,
    });
    throw new KnowledgePipelineError(message, "detecting_candidates", null, { cause: error });
  }
}

function materializeItems(input: {
  candidates: readonly KnowledgeExtractionCandidate[];
  batchId: string;
  document: KnowledgeDocumentContext;
  makeId: () => string;
}): PersistableKnowledgeItem[] {
  const idByLocalId = new Map(input.candidates.map((candidate) => [candidate.localId, input.makeId()]));
  return input.candidates.map((candidate) => ({
    id: idByLocalId.get(candidate.localId) ?? input.makeId(),
    providerItemKey: candidate.localId,
    generationBatchId: input.batchId,
    courseId: input.document.courseId,
    parentId: candidate.parentLocalId ? idByLocalId.get(candidate.parentLocalId) ?? null : null,
    hierarchyLevel: candidate.hierarchyLevel,
    hierarchyPath: candidate.hierarchyPath,
    title: candidate.title,
    normalizedTitle: normalizeKnowledgeTitle(candidate.title),
    description: candidate.description,
    category: candidate.category,
    importance: candidate.importance,
    estimatedDifficulty: candidate.estimatedDifficulty,
    aiConfidence: candidate.aiConfidence,
    sourceDocumentId: input.document.id,
    sourcePageStart: candidate.sourcePageStart,
    sourcePageEnd: candidate.sourcePageEnd,
    sourceExcerpt: candidate.sourceExcerpt,
    sourceChunkIds: [...new Set(candidate.sourceChunkIds)],
    prerequisiteIds: candidate.prerequisiteLocalIds.flatMap((id) => {
      const resolved = idByLocalId.get(id);
      return resolved ? [resolved] : [];
    }),
    relatedIds: candidate.relatedLocalIds.flatMap((id) => {
      const resolved = idByLocalId.get(id);
      return resolved ? [resolved] : [];
    }),
    status: candidate.importance === "excluded"
      ? "hidden"
      : candidate.aiConfidence < LOW_CONFIDENCE_THRESHOLD ? "needs_review" : "draft",
  }));
}

function validateBatchCheckpoints(
  computed: readonly KnowledgeBatch[],
  saved: readonly KnowledgeBatchSnapshot[],
): void {
  if (computed.length !== saved.length) {
    throw new KnowledgePipelineError("保存済みbatch数が現在のdocument_chunksと一致しません", "loading_chunks", null);
  }
  for (const batch of saved) {
    if (computed[batch.batchIndex]?.inputHash !== batch.inputHash) {
      throw new KnowledgePipelineError(
        "document_chunksが生成開始後に変更されました。確認済み項目を保護するため自動上書きしません",
        "loading_chunks",
        batch.batchIndex,
      );
    }
  }
}

function userSafeKnowledgeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.slice(0, 500);
  return "Knowledge Item処理中に予期しないエラーが発生しました";
}
