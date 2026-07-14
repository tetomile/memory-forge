import { describe, expect, it } from "vitest";
import type { LearningContentProvider } from "@/features/ai/provider";
import { mayReplaceGeneratedObjects } from "@/features/learning/editor";
import { routeQuestionType } from "@/features/question-router/router";
import {
  processLearningObjectForKnowledgeItem,
  regenerateLearningObjectCandidate,
  type LearningObjectRepository,
} from "@/features/learning/pipeline";
import type {
  ComparableLearningObject,
  ExistingLearningObject,
  LearningGenerationCheckpoint,
  LearningGenerationJob,
  LearningKnowledgeSource,
  LearningObjectDuplicateLink,
  LearningObjectGenerationInput,
  LearningObjectRegenerationInput,
  LearningObjectValidationInput,
  PersistableLearningObject,
} from "@/features/learning/types";
import type { ComparisonMode } from "@/features/compare-contrast/schema";

const documentId = "10000000-0000-4000-8000-000000000001";
const courseId = "20000000-0000-4000-8000-000000000001";

function source(id: string, answer: string, confidence = 0.9): LearningKnowledgeSource {
  return {
    id,
    courseId,
    courseTitle: "救急医学",
    title: `${answer}の知識`,
    description: `${answer}を想起する。`,
    category: "application",
    importance: "essential",
    estimatedDifficulty: 0.5,
    aiConfidence: confidence,
    status: "approved",
    sourceDocumentId: documentId,
    sourceFilename: "emergency.pdf",
    sourceStoragePath: `user/course/${documentId}/emergency.pdf`,
    sourcePageStart: 8,
    sourcePageEnd: 8,
    sourceExcerpt: `心電図変化がある場合、まず${answer}を投与する。`,
    sourceChunkIds: [`30000000-0000-4000-8000-${id.slice(-12)}`],
    updatedAt: "2026-07-12T00:00:00.000Z",
  };
}

class FakeProvider implements LearningContentProvider {
  failures = new Set<string>();
  failedOnce = new Set<string>();

  async extractKnowledgeItems(): Promise<unknown> {
    throw new Error("unused");
  }

  async generateLearningObjects(input: LearningObjectGenerationInput): Promise<unknown> {
    if (this.failures.has(input.source.id) && !this.failedOnce.has(input.source.id)) {
      this.failedOnce.add(input.source.id);
      throw new Error("temporary provider failure");
    }
    return outputFor(input.source, input.forceType ?? "atomic_qa", input.comparisonMode);
  }

  async validateLearningObjects(input: LearningObjectValidationInput): Promise<unknown> {
    return {
      results: input.candidates.map((candidate) => ({
        localId: candidate.localId,
        verdict: candidate.aiConfidence < 0.75 ? "needs_review" : "valid",
        issues: candidate.aiConfidence < 0.75 ? ["confidenceが低い"] : [],
      })),
    };
  }

  async regenerateLearningObject(input: LearningObjectRegenerationInput): Promise<unknown> {
    const generated = outputFor(input.source, input.forceType ?? input.existing.type, input.comparisonMode ?? input.existing.comparisonMode ?? undefined) as { objects: Array<Record<string, unknown>> };
    const first = generated.objects[0];
    if (first) first.prompt = input.scope === "explanation_only" ? input.existing.prompt : `${String(first.prompt)}（改善候補）`;
    return generated;
  }
}

class MemoryRepository implements LearningObjectRepository {
  readonly sources = new Map<string, LearningKnowledgeSource>();
  readonly checkpoints = new Map<string, LearningGenerationCheckpoint>();
  objects: StoredLearningObject[] = [];
  links: LearningObjectDuplicateLink[] = [];
  job: LearningGenerationJob = {
    id: "40000000-0000-4000-8000-000000000001",
    documentId,
    status: "pending",
    currentStep: "loading_knowledge_item",
    progress: 0,
    totalItems: 0,
    processedItems: 0,
    failedItems: 0,
    attemptCount: 0,
    errorMessage: null,
  };

  async getKnowledgeSource(id: string) { return this.sources.get(id) ?? null; }
  async getOrCreateJob() { return { ...this.job }; }
  async getOrCreateCheckpoint(jobId: string, knowledgeSource: LearningKnowledgeSource, inputHash: string) {
    const existing = this.checkpoints.get(knowledgeSource.id);
    if (existing) return { ...existing };
    const checkpoint: LearningGenerationCheckpoint = {
      id: `50000000-0000-4000-8000-${knowledgeSource.id.slice(-12)}`,
      jobId,
      knowledgeItemId: knowledgeSource.id,
      inputHash,
      status: "pending",
      attemptCount: 0,
      errorMessage: null,
    };
    this.checkpoints.set(knowledgeSource.id, checkpoint);
    await this.refreshJobCounts();
    return { ...checkpoint };
  }
  async startCheckpoint(id: string) { this.mutateCheckpoint(id, { status: "processing", errorMessage: null }, true); }
  async completeCheckpoint(id: string, needsReview: boolean) { this.mutateCheckpoint(id, { status: needsReview ? "needs_review" : "completed", errorMessage: null }); }
  async failCheckpoint(id: string, message: string) { this.mutateCheckpoint(id, { status: "failed", errorMessage: message }); }
  async updateJob(_jobId: string, update: { status: "processing" | "completed" | "failed" | "needs_review"; currentStep: string; progress: number; errorMessage: string | null }) {
    this.job = { ...this.job, ...update };
  }
  async refreshJobCounts() {
    const rows = [...this.checkpoints.values()];
    this.job = {
      ...this.job,
      totalItems: rows.length,
      processedItems: rows.filter((row) => row.status === "completed" || row.status === "needs_review").length,
      failedItems: rows.filter((row) => row.status === "failed").length,
    };
    return { ...this.job };
  }
  async replaceCheckpointObjects(checkpointId: string, next: readonly PersistableLearningObject[]) {
    const existing = this.objects.filter((object) => object.generationItemId === checkpointId);
    if (!mayReplaceGeneratedObjects(existing.map((object) => ({
      userEdited: object.userEdited,
      userConfirmed: false,
      status: object.status,
    })))) return;
    this.objects = [...this.objects.filter((object) => object.generationItemId !== checkpointId), ...next];
  }
  async insertRegenerationCandidates(next: readonly PersistableLearningObject[]) { this.objects.push(...next); }
  async getLearningObject(id: string) {
    const object = this.objects.find((candidate) => candidate.id === id);
    if (!object) return null;
    const knowledgeSource = this.sources.get(object.knowledgeItemId);
    if (!knowledgeSource) return null;
    return { source: knowledgeSource, object: toExisting(object) };
  }
  async listComparableObjects(knowledgeItemId: string): Promise<ComparableLearningObject[]> {
    const knowledgeSource = this.sources.get(knowledgeItemId);
    if (!knowledgeSource) return [];
    return this.objects.filter((object) => this.sources.get(object.knowledgeItemId)?.courseId === knowledgeSource.courseId).map((object) => ({
      id: object.id,
      knowledgeItemId: object.knowledgeItemId,
      normalizedPrompt: object.normalizedPrompt,
      normalizedAnswer: object.normalizedAnswer,
      sourceExcerpt: object.sourceExcerpt,
      sourceChunkIds: object.sourceChunkIds,
      status: object.status,
      userEdited: object.userEdited,
    }));
  }
  async upsertDuplicateLinks(links: readonly LearningObjectDuplicateLink[]) { this.links = [...links]; }
  async markNeedsReview(ids: readonly string[]) {
    this.objects = this.objects.map((object) => ids.includes(object.id) && !object.userEdited && object.status !== "approved"
      ? { ...object, status: "needs_review", validationStatus: "needs_review" }
      : object);
  }
  private mutateCheckpoint(id: string, update: Partial<LearningGenerationCheckpoint>, increment = false) {
    const entry = [...this.checkpoints.entries()].find(([, checkpoint]) => checkpoint.id === id);
    if (!entry) throw new Error("checkpoint missing");
    const [key, checkpoint] = entry;
    this.checkpoints.set(key, { ...checkpoint, ...update, attemptCount: checkpoint.attemptCount + (increment ? 1 : 0) });
  }
}

describe("Learning Object pipeline integration", () => {
  it("passes the routed Atomic/Cloze type through structured generation and unapproved persistence", async () => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const knowledge = source("60000000-0000-4000-8000-000000000000", "血圧");
    repository.sources.set(knowledge.id, knowledge);
    const route = routeQuestionType({
      learningMode: "medicine", examType: "cbt", learnerLevel: "intermediate", generationPreference: "balanced",
      category: "definition", importance: "essential", descriptionLength: 20, sourceExcerptLength: 60,
      hasMultiplePoints: false, existingObjects: [], manualOverride: null,
      taxonomyAssignments: [{ dimension: "knowledge_kind", code: "definition", assignmentRole: "primary", assignmentSource: "user", reviewStatus: "confirmed" }],
    });
    const result = await processLearningObjectForKnowledgeItem({ knowledgeItemId: knowledge.id, repository, provider, forceType: route.selectedQuestionType });
    expect(route.selectedQuestionType).toBe("cloze");
    expect(result.learningObjectIds).toHaveLength(1);
    expect(repository.objects[0]).toMatchObject({ type: "cloze", sourceDocumentId: documentId });
    expect(repository.objects[0]?.status).not.toBe("approved");
  });

  it("persists structured Atomic Q&A/Cloze with provenance and needs_review", async () => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const atomic = source("60000000-0000-4000-8000-000000000001", "カルシウム製剤");
    const cloze = source("60000000-0000-4000-8000-000000000002", "ブドウ糖");
    const low = source("60000000-0000-4000-8000-000000000003", "インスリン", 0.6);
    repository.sources.set(atomic.id, atomic);
    repository.sources.set(cloze.id, cloze);
    repository.sources.set(low.id, low);

    await processLearningObjectForKnowledgeItem({ knowledgeItemId: atomic.id, repository, provider });
    await processLearningObjectForKnowledgeItem({ knowledgeItemId: cloze.id, repository, provider: new ForceClozeProvider(provider) });
    const lowResult = await processLearningObjectForKnowledgeItem({ knowledgeItemId: low.id, repository, provider });

    expect(repository.objects.map((object) => object.type)).toEqual(["atomic_qa", "cloze", "atomic_qa"]);
    expect(repository.objects.every((object) => object.sourceDocumentId === documentId && object.sourceChunkIds.length === 1)).toBe(true);
    expect(lowResult.status).toBe("needs_review");
    expect(repository.objects[2]?.validationStatus).toBe("needs_review");
  });

  it("routes and persists a grounded Cause/Effect candidate in either direction without approval", async () => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const knowledge: LearningKnowledgeSource = {
      ...source("60000000-0000-4000-8000-000000000004", "一回拍出量が減少する"),
      category: "mechanism",
      description: "後負荷の増加は一回拍出量を減少させる。",
      sourceExcerpt: "後負荷が増加すると、一回拍出量が減少する。",
    };
    repository.sources.set(knowledge.id, knowledge);
    const route = routeQuestionType({
      learningMode: "medicine", examType: "custom", learnerLevel: "intermediate", generationPreference: "balanced",
      category: "mechanism", importance: "important", descriptionLength: 40, sourceExcerptLength: 80,
      hasMultiplePoints: false, taxonomyAssignments: [{ dimension: "knowledge_kind", code: "mechanism_pathophysiology", assignmentRole: "primary", assignmentSource: "user", reviewStatus: "confirmed" }],
      existingObjects: [], manualOverride: null,
      causalEvidence: { status: "supported", direction: "cause_to_effect" },
    });
    const result = await processLearningObjectForKnowledgeItem({
      knowledgeItemId: knowledge.id, repository, provider, forceType: route.selectedQuestionType,
      ...(route.causeEffectDirection ? { causeEffectDirection: route.causeEffectDirection } : {}),
    });
    expect(route).toMatchObject({ selectedQuestionType: "cause_effect", causeEffectDirection: "cause_to_effect" });
    expect(result.status).toBe("completed");
    expect(repository.objects[0]).toMatchObject({
      type: "cause_effect", schemaVersion: "cause-effect-v1", direction: "cause_to_effect",
      cause: "後負荷が増加する", effect: "一回拍出量が減少する", answer: "一回拍出量が減少する", status: "draft",
    });
  });

  it.each(["similarities_and_differences", "differences_only", "choose_distinguishing_feature"] as const)("persists Compare/Contrast mode %s through the fake provider pipeline", async (comparisonMode) => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const knowledge: LearningKnowledgeSource = {
      ...source(`60000000-0000-4000-8000-00000000010${comparisonMode === "similarities_and_differences" ? "5" : comparisonMode === "differences_only" ? "6" : "7"}`, "変動性"),
      category: "comparison",
      description: "喘息とCOPDを症状と治療で比較する。",
      sourceExcerpt: "喘息とCOPDを比較すると、共通点として気流制限がある。症状では喘息は変動性、COPDは持続性で異なる。一方、治療では喘息は吸入ステロイド、COPDは気管支拡張薬で異なる。",
    };
    repository.sources.set(knowledge.id, knowledge);
    const result = await processLearningObjectForKnowledgeItem({
      knowledgeItemId: knowledge.id,
      repository,
      provider,
      forceType: "compare_contrast",
      comparisonMode,
      generationVersionContext: { provider: "fake", model: "fake-v1", routerVersion: "question-router-v3", taxonomyVersion: "medical-taxonomy-v1", routeDecisionId: null },
    });
    expect(result.status).toBe("completed");
    expect(repository.objects[0]).toMatchObject({
      type: "compare_contrast", schemaVersion: "compare-contrast-v1", comparisonMode,
      subjectA: "喘息", subjectB: "COPD", comparisonAxes: ["symptoms", "treatment"], status: "draft",
    });
  });

  it("retries only the failed Knowledge Item and keeps successful objects", async () => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const first = source("60000000-0000-4000-8000-000000000011", "カルシウム製剤");
    const second = source("60000000-0000-4000-8000-000000000012", "インスリン");
    repository.sources.set(first.id, first);
    repository.sources.set(second.id, second);
    provider.failures.add(second.id);

    await processLearningObjectForKnowledgeItem({ knowledgeItemId: first.id, repository, provider });
    await expect(processLearningObjectForKnowledgeItem({ knowledgeItemId: second.id, repository, provider })).rejects.toThrow("temporary provider failure");
    const retainedId = repository.objects[0]?.id;
    await processLearningObjectForKnowledgeItem({ knowledgeItemId: second.id, repository, provider });

    expect(repository.objects).toHaveLength(2);
    expect(repository.objects[0]?.id).toBe(retainedId);
    expect(repository.checkpoints.get(first.id)?.attemptCount).toBe(1);
    expect(repository.checkpoints.get(second.id)?.attemptCount).toBe(2);
  });

  it("stores regeneration as a new candidate and never overwrites user-edited content", async () => {
    const repository = new MemoryRepository();
    const provider = new FakeProvider();
    const item = source("60000000-0000-4000-8000-000000000021", "カルシウム製剤");
    repository.sources.set(item.id, item);
    await processLearningObjectForKnowledgeItem({ knowledgeItemId: item.id, repository, provider });
    const original = repository.objects[0];
    if (!original) throw new Error("original missing");
    repository.objects[0] = { ...original, prompt: "ユーザーが編集した問題", userEdited: true, status: "approved" };

    const candidateId = await regenerateLearningObjectCandidate({
      objectId: original.id,
      scope: "full",
      repository,
      provider,
      generationVersionContext: {
        provider: "fake",
        model: "fake-regeneration-v2",
        routerVersion: null,
        taxonomyVersion: null,
        routeDecisionId: null,
      },
    });

    expect(repository.objects).toHaveLength(2);
    expect(repository.objects[0]?.prompt).toBe("ユーザーが編集した問題");
    expect(repository.objects[1]?.id).toBe(candidateId);
    expect(repository.objects[1]?.isRegenerationCandidate).toBe(true);
    expect(repository.objects[1]?.status).toBe("needs_review");
    expect(repository.objects[1]?.generationProvenance).toMatchObject({
      schemaVersion: "generation-provenance-v2",
      provider: "fake",
      model: "fake-regeneration-v2",
      promptKey: "atomic-qa-v1",
      promptVersion: "atomic-qa-v1",
    });
  });
});

class ForceClozeProvider implements LearningContentProvider {
  constructor(private readonly delegate: FakeProvider) {}
  extractKnowledgeItems() { return this.delegate.extractKnowledgeItems(); }
  generateLearningObjects(input: LearningObjectGenerationInput) { return this.delegate.generateLearningObjects({ ...input, forceType: "cloze" }); }
  validateLearningObjects(input: LearningObjectValidationInput) { return this.delegate.validateLearningObjects(input); }
  regenerateLearningObject(input: LearningObjectRegenerationInput) { return this.delegate.regenerateLearningObject(input); }
}

function outputFor(item: LearningKnowledgeSource, type: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast", comparisonMode: ComparisonMode = "differences_only") {
  const answer = item.sourceExcerpt.match(/まず(.+?)を投与/u)?.[1] ?? item.title;
  if (type === "cause_effect") return {
    objects: [{
      localId: `card-${item.id.slice(-4)}`, type, schemaVersion: "cause-effect-v1",
      direction: "cause_to_effect", cause: "後負荷が増加する", effect: "一回拍出量が減少する",
      prompt: "後負荷が増加すると何が起こりますか。", answer: "一回拍出量が減少する", acceptedAnswers: [],
      explanation: "根拠文章は後負荷の増加から一回拍出量の減少への因果方向を示す。",
      hint: null, misconception: null, importance: item.importance, estimatedDifficulty: item.estimatedDifficulty,
      aiConfidence: item.aiConfidence, sourceDocumentId: item.sourceDocumentId, sourcePageStart: item.sourcePageStart,
      sourcePageEnd: item.sourcePageEnd, sourceExcerpt: item.sourceExcerpt, sourceChunkIds: item.sourceChunkIds,
    }],
  };
  if (type === "compare_contrast") {
    const similarities = comparisonMode === "similarities_and_differences"
      ? [{ axis: "symptoms", sharedFeature: "気流制限" }]
      : [];
    const differences = comparisonMode === "similarities_and_differences"
      ? [{ axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }]
      : [
          { axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" },
          { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" },
        ];
    return { objects: [{
      localId: `card-${item.id.slice(-4)}`, type, schemaVersion: "compare-contrast-v1", direction: null, cause: null, effect: null,
      comparisonMode, subjectA: "喘息", subjectB: "COPD", comparisonAxes: ["symptoms", "treatment"],
      expectedSimilarities: similarities, expectedDifferences: differences,
      prompt: "喘息とCOPDの特徴を比較してください。", answer: comparisonMode === "choose_distinguishing_feature" ? "変動性" : "吸入ステロイド",
      acceptedAnswers: [], explanation: "根拠文章の症状と治療の軸で比較する。", hint: null, misconception: null,
      importance: item.importance, estimatedDifficulty: item.estimatedDifficulty, aiConfidence: item.aiConfidence,
      sourceDocumentId: item.sourceDocumentId, sourcePageStart: item.sourcePageStart, sourcePageEnd: item.sourcePageEnd,
      sourceExcerpt: item.sourceExcerpt, sourceChunkIds: item.sourceChunkIds,
    }] };
  }
  return {
    objects: [{
      localId: `card-${item.id.slice(-4)}`,
      type,
      prompt: type === "cloze"
        ? "心電図変化がある場合、まず{{blank}}を投与する。"
        : "心電図変化がある場合、最初に投与するものは何か。",
      answer,
      acceptedAnswers: [],
      explanation: `${answer}を最初に投与することが根拠文章に示されている。`,
      hint: null,
      misconception: null,
      importance: item.importance,
      estimatedDifficulty: item.estimatedDifficulty,
      aiConfidence: item.aiConfidence,
      sourceDocumentId: item.sourceDocumentId,
      sourcePageStart: item.sourcePageStart,
      sourcePageEnd: item.sourcePageEnd,
      sourceExcerpt: item.sourceExcerpt,
      sourceChunkIds: item.sourceChunkIds,
    }],
  };
}

type StoredLearningObject = Omit<PersistableLearningObject, "userEdited"> & { userEdited: boolean };

function toExisting(object: StoredLearningObject): ExistingLearningObject {
  return {
    id: object.id,
    knowledgeItemId: object.knowledgeItemId,
    type: object.type,
    schemaVersion: object.schemaVersion,
    direction: object.direction,
    cause: object.cause,
    effect: object.effect,
    comparisonMode: object.comparisonMode,
    subjectA: object.subjectA,
    subjectB: object.subjectB,
    comparisonAxes: object.comparisonAxes,
    expectedSimilarities: object.expectedSimilarities,
    expectedDifferences: object.expectedDifferences,
    generationProvenance: object.generationProvenance,
    prompt: object.prompt,
    answer: object.answer,
    acceptedAnswers: object.acceptedAnswers,
    explanation: object.explanation,
    hint: object.hint,
    misconception: object.misconception,
    importance: object.importance,
    estimatedDifficulty: object.estimatedDifficulty,
    aiConfidence: object.aiConfidence,
    sourceDocumentId: object.sourceDocumentId,
    sourcePageStart: object.sourcePageStart,
    sourcePageEnd: object.sourcePageEnd,
    sourceExcerpt: object.sourceExcerpt,
    sourceChunkIds: object.sourceChunkIds,
    userEdited: object.userEdited,
    status: object.status,
  };
}
