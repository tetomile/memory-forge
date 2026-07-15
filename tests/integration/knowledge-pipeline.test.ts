import { describe, expect, it } from "vitest";
import type { LearningContentProvider } from "@/features/ai/provider";
import {
  KnowledgePipelineError,
  processKnowledgeDocument,
  type KnowledgeBatchInsert,
  type KnowledgeProcessingRepository,
} from "@/features/knowledge/pipeline";
import type {
  ComparableKnowledgeItem,
  KnowledgeBatchSnapshot,
  KnowledgeCandidateLink,
  KnowledgeJobSnapshot,
  PersistableKnowledgeItem,
} from "@/features/knowledge/types";
import type { AutomaticMedicalTaxonomyLabeling } from "@/features/medical-taxonomy/automatic-label";

const DOCUMENT_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";
const CHUNK_1 = "44444444-4444-4444-8444-444444444444";
const CHUNK_2 = "55555555-5555-4555-8555-555555555555";

class MemoryKnowledgeRepository implements KnowledgeProcessingRepository {
  job: KnowledgeJobSnapshot = {
    id: JOB_ID,
    documentId: DOCUMENT_ID,
    status: "pending",
    currentStep: "loading_chunks",
    progress: 0,
    attemptCount: 0,
    errorMessage: null,
  };
  batches: KnowledgeBatchSnapshot[] = [];
  items: PersistableKnowledgeItem[] = [];
  links: KnowledgeCandidateLink[] = [];
  automaticTaxonomy: { knowledgeItemId: string; labeling: AutomaticMedicalTaxonomyLabeling }[] = [];
  learningMode: "general" | "medicine" = "general";
  subject = "Psychology";

  async getDocument() {
    return { id: DOCUMENT_ID, courseId: COURSE_ID, courseTitle: "Learning", subject: this.subject, learningMode: this.learningMode, filename: "memory.pdf", extractionStatus: "completed", ocrStatus: "not_required" };
  }
  async getDocumentChunks() {
    return [
      { id: CHUNK_1, documentId: DOCUMENT_ID, pageStart: 1, pageEnd: 1, headingPath: ["Chapter 1"], rawContent: "Active recall strengthens memory. ".repeat(240), normalizedContent: "Active recall strengthens memory. ".repeat(240) },
      { id: CHUNK_2, documentId: DOCUMENT_ID, pageStart: 2, pageEnd: 2, headingPath: ["Chapter 2"], rawContent: "Spaced repetition schedules review. ".repeat(240), normalizedContent: "Spaced repetition schedules review. ".repeat(240) },
    ];
  }
  async getOrCreateJob() { if (this.job.status === "failed") this.job = { ...this.job, status: "pending", errorMessage: null }; return this.job; }
  async startJob() { this.job = { ...this.job, status: "processing", attemptCount: this.job.attemptCount + 1 }; }
  async updateJob(_id: string, update: Parameters<KnowledgeProcessingRepository["updateJob"]>[1]) { this.job = { ...this.job, status: update.status, currentStep: update.currentStep, progress: update.progress, errorMessage: update.errorMessage }; }
  async ensureBatches(inputs: readonly KnowledgeBatchInsert[]) {
    if (this.batches.length > 0) return;
    this.batches = inputs.map((batch, index) => ({ id: `66666666-6666-4666-8666-66666666666${index}`, jobId: JOB_ID, batchIndex: batch.batchIndex, inputHash: batch.inputHash, status: "pending", attemptCount: 0, errorMessage: null }));
  }
  async listBatches() { return this.batches; }
  async startBatch(id: string) { this.batches = this.batches.map((batch) => batch.id === id ? { ...batch, status: "processing", attemptCount: batch.attemptCount + 1 } : batch); }
  async completeBatch(id: string) { this.batches = this.batches.map((batch) => batch.id === id ? { ...batch, status: "completed", errorMessage: null } : batch); }
  async failBatch(id: string, message: string) { this.batches = this.batches.map((batch) => batch.id === id ? { ...batch, status: "failed", errorMessage: message } : batch); }
  async replaceBatchItems(batchId: string, items: readonly PersistableKnowledgeItem[]) { this.items = [...this.items.filter((item) => item.generationBatchId !== batchId), ...items]; }
  async persistAutomaticMedicalTaxonomy(input: readonly { knowledgeItemId: string; labeling: AutomaticMedicalTaxonomyLabeling }[]) { this.automaticTaxonomy = [...this.automaticTaxonomy, ...input]; }
  async listCourseItems(): Promise<ComparableKnowledgeItem[]> { return this.items.map((item) => ({ id: item.id, courseId: item.courseId, parentId: item.parentId, hierarchyLevel: item.hierarchyLevel, hierarchyPath: item.hierarchyPath, title: item.title, normalizedTitle: item.normalizedTitle, description: item.description, sourceDocumentId: item.sourceDocumentId, sourceExcerpt: item.sourceExcerpt, status: item.status, userConfirmed: false, userEdited: false })); }
  async upsertCandidateLinks(links: readonly KnowledgeCandidateLink[]) { this.links = [...links]; }
  async markItemsNeedsReview() {}
  async updateParentLinks() {}
}

describe("Phase 3 Knowledge Item pipeline", () => {
  it("persists batches incrementally and retries only the failed range", async () => {
    const repository = new MemoryKnowledgeRepository();
    const calls = new Map<number, number>();
    let failedOnce = false;
    const provider: Pick<LearningContentProvider, "extractKnowledgeItems"> = {
      extractKnowledgeItems: async ({ batch }) => {
        calls.set(batch.batchIndex, (calls.get(batch.batchIndex) ?? 0) + 1);
        if (batch.batchIndex === 1 && !failedOnce) {
          failedOnce = true;
          throw new Error("Temporary provider failure");
        }
        const segment = batch.segments[0]!;
        const excerpt = segment.content.slice(0, 32).trim();
        return { items: [{
          localId: `item_${batch.batchIndex}`,
          parentLocalId: null,
          hierarchyLevel: "concept",
          hierarchyPath: [batch.headingCandidates[0] ?? `Page ${batch.pageStart}`],
          title: batch.batchIndex === 0 ? "Active recall" : "Spaced repetition",
          description: excerpt,
          category: "mechanism",
          importance: "important",
          estimatedDifficulty: 0.5,
          aiConfidence: 0.9,
          sourcePageStart: batch.pageStart,
          sourcePageEnd: batch.pageEnd,
          sourceExcerpt: excerpt,
          sourceChunkIds: [segment.chunkId],
          prerequisiteLocalIds: [],
          relatedLocalIds: [],
        }] };
      },
    };
    const detector = { detect: () => [] };
    const ids = [
      "77777777-7777-4777-8777-777777777777",
      "88888888-8888-4888-8888-888888888888",
    ];
    const run = () => processKnowledgeDocument({
      documentId: DOCUMENT_ID,
      repository,
      provider,
      detector,
      idFactory: () => ids.shift() ?? "99999999-9999-4999-8999-999999999999",
    });

    expect((await run()).status).toBe("processing");
    await expect(run()).rejects.toBeInstanceOf(KnowledgePipelineError);
    expect(repository.batches[0]?.status).toBe("completed");
    expect(repository.batches[1]?.status).toBe("failed");

    expect((await run()).status).toBe("processing");
    const final = await run();
    expect(final.status).toBe("completed");
    expect(calls.get(0)).toBe(1);
    expect(calls.get(1)).toBe(2);
    expect(repository.items).toHaveLength(2);
    expect(repository.items.map((item) => item.sourcePageStart)).toEqual([1, 2]);
    expect(repository.items.map((item) => item.sourceChunkIds[0])).toEqual([CHUNK_1, CHUNK_2]);
    expect(repository.automaticTaxonomy).toEqual([]);
  });

  it("persists item-level automatic labels only for medical generation", async () => {
    const repository = new MemoryKnowledgeRepository();
    repository.learningMode = "medicine";
    repository.subject = "";
    const provider: Pick<LearningContentProvider, "extractKnowledgeItems"> = {
      extractKnowledgeItems: async ({ batch }) => {
        const segment = batch.segments[0]!;
        const excerpt = segment.content.slice(0, 32).trim();
        return { items: [{
          localId: `heart_${batch.batchIndex}`,
          parentLocalId: null,
          hierarchyLevel: "concept",
          hierarchyPath: ["循環"],
          title: "心拍出量",
          description: "心拍出量の生理学的関係",
          category: "mechanism",
          importance: "important",
          estimatedDifficulty: 0.5,
          aiConfidence: 0.9,
          sourcePageStart: batch.pageStart,
          sourcePageEnd: batch.pageEnd,
          sourceExcerpt: excerpt,
          sourceChunkIds: [segment.chunkId],
          prerequisiteLocalIds: [],
          relatedLocalIds: [],
        }] };
      },
    };
    const run = () => processKnowledgeDocument({
      documentId: DOCUMENT_ID,
      repository,
      provider,
      detector: { detect: () => [] },
    });

    await run();
    await run();
    await run();

    expect(repository.automaticTaxonomy).toHaveLength(2);
    expect(repository.automaticTaxonomy.every((entry) => entry.labeling.assignments.some((assignment) => assignment.dimension === "organ_system" && assignment.code === "cardiovascular"))).toBe(true);
  });
});
