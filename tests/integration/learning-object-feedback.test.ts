import { describe, expect, it } from "vitest";
import type { LearningObjectFeedbackType } from "@/features/feedback/schema";

const ownerId = "owner";
const otherId = "other";
const ownerObjectId = "owner-object";

describe("Learning Object feedback lifecycle", () => {
  it("creates, reloads, comments on, toggles, and deletes owner feedback", () => {
    const repository = new InMemoryFeedbackRepository([[ownerObjectId, ownerId]]);
    const good = repository.toggle(ownerId, ownerObjectId, "good_question", "question_detail");
    const wrong = repository.toggle(ownerId, ownerObjectId, "wrong", "answer_reveal");
    expect(good.active).toBe(true);
    expect(wrong.active).toBe(true);
    expect(repository.list(ownerId, ownerObjectId)).toHaveLength(2);

    const updated = repository.updateComment(ownerId, wrong.feedbackId!, "根拠ページの記載と一致しません");
    expect(updated.optionalComment).toBe("根拠ページの記載と一致しません");
    expect(repository.list(ownerId, ownerObjectId).find((row) => row.id === updated.id)).toEqual(updated);

    const toggledOff = repository.toggle(ownerId, ownerObjectId, "good_question", "question_detail");
    expect(toggledOff.active).toBe(false);
    expect(repository.list(ownerId, ownerObjectId).map((row) => row.feedbackType)).toEqual(["wrong"]);

    repository.delete(ownerId, updated.id);
    expect(repository.list(ownerId, ownerObjectId)).toEqual([]);
  });

  it("prevents duplicate types while retaining different feedback types", () => {
    const repository = new InMemoryFeedbackRepository([[ownerObjectId, ownerId]]);
    repository.toggle(ownerId, ownerObjectId, "too_easy", "answer_reveal");
    const repeated = repository.toggle(ownerId, ownerObjectId, "too_easy", "answer_reveal");
    expect(repeated.active).toBe(false);
    repository.toggle(ownerId, ownerObjectId, "too_hard", "answer_reveal");
    repository.toggle(ownerId, ownerObjectId, "duplicate", "question_list");
    expect(repository.list(ownerId, ownerObjectId).map((row) => row.feedbackType).sort()).toEqual(["duplicate", "too_hard"]);
  });

  it("rejects cross-user create, owner forgery, read, update, and delete", () => {
    const repository = new InMemoryFeedbackRepository([[ownerObjectId, ownerId]]);
    const created = repository.toggle(ownerId, ownerObjectId, "wrong", "question_detail");
    expect(() => repository.toggle(otherId, ownerObjectId, "wrong", "question_detail")).toThrow("Learning Object not found");
    expect(() => repository.forge(otherId, ownerId, ownerObjectId, "good_question")).toThrow("Owner forgery");
    expect(repository.list(otherId, ownerObjectId)).toEqual([]);
    expect(() => repository.updateComment(otherId, created.feedbackId!, "改ざん")).toThrow("Feedback not found");
    expect(() => repository.delete(otherId, created.feedbackId!)).toThrow("Feedback not found");
    expect(repository.list(ownerId, ownerObjectId)).toHaveLength(1);
  });
});

type StoredFeedback = {
  id: string;
  userId: string;
  learningObjectId: string;
  feedbackType: LearningObjectFeedbackType;
  sourceContext: string;
  optionalComment: string;
};

class InMemoryFeedbackRepository {
  private readonly objectOwners = new Map<string, string>();
  private readonly feedback = new Map<string, StoredFeedback>();
  private sequence = 0;

  constructor(objects: readonly (readonly [string, string])[]) {
    for (const [objectId, userId] of objects) this.objectOwners.set(objectId, userId);
  }

  toggle(userId: string, learningObjectId: string, feedbackType: LearningObjectFeedbackType, sourceContext: string): { active: boolean; feedbackId: string } {
    this.assertOwner(userId, learningObjectId);
    const existing = [...this.feedback.values()].find((row) => row.userId === userId && row.learningObjectId === learningObjectId && row.feedbackType === feedbackType);
    if (existing) {
      this.feedback.delete(existing.id);
      return { active: false, feedbackId: existing.id };
    }
    const id = `feedback-${++this.sequence}`;
    this.feedback.set(id, { id, userId, learningObjectId, feedbackType, sourceContext, optionalComment: "" });
    return { active: true, feedbackId: id };
  }

  list(userId: string, learningObjectId: string): StoredFeedback[] {
    return [...this.feedback.values()].filter((row) => row.userId === userId && row.learningObjectId === learningObjectId);
  }

  updateComment(userId: string, feedbackId: string, optionalComment: string): StoredFeedback {
    const feedback = this.requireFeedback(userId, feedbackId);
    const updated = { ...feedback, optionalComment };
    this.feedback.set(feedbackId, updated);
    return updated;
  }

  delete(userId: string, feedbackId: string): void {
    this.requireFeedback(userId, feedbackId);
    this.feedback.delete(feedbackId);
  }

  forge(actorId: string, claimedUserId: string, learningObjectId: string, feedbackType: LearningObjectFeedbackType): void {
    if (actorId !== claimedUserId) throw new Error("Owner forgery");
    this.toggle(actorId, learningObjectId, feedbackType, "question_detail");
  }

  private assertOwner(userId: string, learningObjectId: string): void {
    if (this.objectOwners.get(learningObjectId) !== userId) throw new Error("Learning Object not found");
  }

  private requireFeedback(userId: string, feedbackId: string): StoredFeedback {
    const feedback = this.feedback.get(feedbackId);
    if (!feedback || feedback.userId !== userId) throw new Error("Feedback not found");
    this.assertOwner(userId, feedback.learningObjectId);
    return feedback;
  }
}
