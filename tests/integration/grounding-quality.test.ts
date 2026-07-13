import { describe, expect, it } from "vitest";
import { evaluateGrounding, type GroundingInput } from "@/features/grounding/quality";

describe("grounding persistence lifecycle", () => {
  it("persists deterministic results, invalidates an edited object, and keeps only grounded approved objects in the queue", () => {
    const repository = new MemoryGroundingRepository();
    repository.save("grounded", base());
    repository.save("weak", base({ answer: "資料にない答え" }));
    repository.save("draft", base({ status: "draft" }));

    expect(repository.queue()).toEqual(["grounded"]);
    const edited = repository.edit("grounded");
    expect(edited.groundingStatus).toBe("needs_human_review");
    expect(repository.queue()).toEqual([]);
    const rechecked = repository.revalidate("grounded");
    expect(rechecked.groundingStatus).toBe("grounded");
    expect(rechecked.groundingVersion).toBe(2);
    expect(repository.queue()).toEqual(["grounded"]);
  });
});

class MemoryGroundingRepository {
  private readonly objects = new Map<string, StoredObject>();

  save(id: string, input: GroundingInput): void {
    const result = evaluateGrounding(input);
    this.objects.set(id, { input, ...result, groundingVersion: 1 });
  }

  edit(id: string): StoredObject {
    const current = this.require(id);
    const edited = { ...current, input: { ...current.input, userEditedAfterCheck: true }, groundingStatus: "needs_human_review" as const };
    this.objects.set(id, edited);
    return edited;
  }

  revalidate(id: string): StoredObject {
    const current = this.require(id);
    const input = { ...current.input, userEditedAfterCheck: false };
    const result = evaluateGrounding(input);
    const next = { input, ...result, groundingVersion: current.groundingVersion + 1 };
    this.objects.set(id, next);
    return next;
  }

  queue(): string[] {
    return [...this.objects.entries()]
      .filter(([, object]) => object.input.status === "approved" && object.groundingStatus === "grounded")
      .map(([id]) => id);
  }

  private require(id: string): StoredObject {
    const object = this.objects.get(id);
    if (!object) throw new Error("Missing test object");
    return object;
  }
}

type StoredObject = ReturnType<typeof evaluateGrounding> & { input: GroundingInput; groundingVersion: number };

function base(overrides: Partial<GroundingInput> = {}): GroundingInput {
  return {
    sourceDocumentId: "document-1",
    sourceDocument: { id: "document-1", pageCount: 1 },
    sourceChunkIds: ["chunk-1"],
    sourceChunks: [{ id: "chunk-1", documentId: "document-1", pageStart: 1, pageEnd: 1, rawContent: "血圧は120mmHgです" }],
    sourcePageStart: 1,
    sourcePageEnd: 1,
    sourceExcerpt: "血圧は120mmHgです",
    prompt: "この値を何と呼びますか",
    answer: "血圧",
    acceptedAnswers: [],
    validationStatus: "valid",
    status: "approved",
    duplicateCandidate: false,
    userEditedAfterCheck: false,
    ...overrides,
  };
}
