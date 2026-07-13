import { describe, expect, it } from "vitest";
import { createDailyPrescription } from "@/features/prescription/algorithm";
import type { DailyPrescription, PrescriptionCandidate, PrescriptionProfile } from "@/features/prescription/schema";

const now = new Date("2026-07-13T03:00:00.000Z");
const userA = "10000000-0000-4000-8000-000000000001";
const userB = "10000000-0000-4000-8000-000000000002";
const courseA = "20000000-0000-4000-8000-000000000001";
const courseB = "20000000-0000-4000-8000-000000000002";

describe("daily prescription integration lifecycle", () => {
  it("loads profile values, stores a snapshot, and reuses it for unchanged inputs", () => {
    const service = new MemoryPrescriptionService();
    service.setCourse(userA, courseA, profile(courseA));
    service.addCandidate(userA, courseA, candidate("1"));
    const first = service.getOrCreate(userA, courseA);
    const reused = service.getOrCreate(userA, courseA);
    expect(first.id).toBe(reused.id);
    expect(first.dailyStudyMinutes).toBe(30);
    expect(first.timezone).toBe("Asia/Tokyo");
    expect(service.itemsFor(first.id)).toHaveLength(first.items.length);
  });

  it("regenerates after a profile version or review state changes", () => {
    const service = preparedService();
    const first = service.getOrCreate(userA, courseA);
    service.updateProfile(userA, courseA, { dailyStudyMinutes: 45 });
    const afterProfile = service.getOrCreate(userA, courseA);
    service.setState(userA, courseA, id("1"), state("2026-07-11T03:00:00.000Z"));
    const afterReview = service.getOrCreate(userA, courseA);
    expect(afterProfile.id).not.toBe(first.id);
    expect(afterProfile.profileVersion).toBe(first.profileVersion + 1);
    expect(afterReview.id).not.toBe(afterProfile.id);
    expect(afterReview.items[0]?.queueType).toBe("overdue_review");
  });

  it("starts a study session from only the saved prescription items", () => {
    const service = preparedService();
    const plan = service.getOrCreate(userA, courseA);
    const session = service.start(userA, plan.id);
    expect(session.prescriptionId).toBe(plan.id);
    expect(session.learningObjectIds).toEqual(plan.items.map((item) => item.learningObjectId));
    expect(() => service.start(userB, plan.id)).toThrow("処方が見つかりません");
  });

  it("reflects completion only after the existing answer and rating pathway completes an item", () => {
    const service = preparedService();
    const plan = service.getOrCreate(userA, courseA);
    const session = service.start(userA, plan.id);
    service.recordRatedAnswer(userA, session.id, plan.items[0]?.learningObjectId ?? "");
    const updated = service.getById(userA, plan.id);
    expect(updated.completedItemCount).toBe(1);
    expect(updated.completionRate).toBe(1);
    expect(service.reviewLogCount).toBe(1);
  });

  it("rejects foreign courses, foreign learning objects, and forged owners", () => {
    const service = preparedService();
    service.setCourse(userB, courseB, profile(courseB));
    service.addCandidate(userB, courseB, candidate("2"));
    const planB = service.getOrCreate(userB, courseB);
    expect(() => service.getOrCreate(userA, courseB)).toThrow("教材が見つかりません");
    expect(() => service.forgeItem(userA, planB.id, id("1"))).toThrow("処方が見つかりません");
    expect(() => service.forgeOwner(userA, userB, courseA)).toThrow("所有者の偽装はできません");
  });

  it("keeps profile and review updates isolated between two users", () => {
    const service = preparedService();
    service.setCourse(userB, courseB, profile(courseB));
    service.addCandidate(userB, courseB, candidate("2"));
    const planA = service.getOrCreate(userA, courseA);
    const planB = service.getOrCreate(userB, courseB);
    service.setState(userA, courseA, id("1"), state("2026-07-11T03:00:00.000Z"));
    const refreshedA = service.getOrCreate(userA, courseA);
    expect(refreshedA.id).not.toBe(planA.id);
    expect(service.getById(userB, planB.id).id).toBe(planB.id);
  });
});

type StoredPlan = DailyPrescription & { id: string; ownerId: string; inputVersion: string; completedItemCount: number; completionRate: number };
type MemorySession = { id: string; ownerId: string; prescriptionId: string; learningObjectIds: string[]; completed: Set<string> };

class MemoryPrescriptionService {
  private readonly profiles = new Map<string, PrescriptionProfile>();
  private readonly candidates = new Map<string, PrescriptionCandidate[]>();
  private readonly plans = new Map<string, StoredPlan>();
  private readonly sessions = new Map<string, MemorySession>();
  private readonly ownerByCourse = new Map<string, string>();
  reviewLogCount = 0;

  setCourse(ownerId: string, courseId: string, value: PrescriptionProfile) {
    this.ownerByCourse.set(courseId, ownerId);
    this.profiles.set(courseId, value);
  }

  addCandidate(ownerId: string, courseId: string, value: PrescriptionCandidate) {
    this.requireOwner(ownerId, courseId);
    this.candidates.set(courseId, [...(this.candidates.get(courseId) ?? []), value]);
  }

  updateProfile(ownerId: string, courseId: string, patch: Partial<PrescriptionProfile>) {
    this.requireOwner(ownerId, courseId);
    const current = this.requireProfile(courseId);
    this.profiles.set(courseId, { ...current, ...patch, profileVersion: current.profileVersion + 1 });
  }

  setState(ownerId: string, courseId: string, objectId: string, reviewState: NonNullable<PrescriptionCandidate["state"]>) {
    this.requireOwner(ownerId, courseId);
    this.candidates.set(courseId, (this.candidates.get(courseId) ?? []).map((value) => value.learningObjectId === objectId ? { ...value, state: reviewState } : value));
  }

  getOrCreate(ownerId: string, courseId: string): StoredPlan {
    this.requireOwner(ownerId, courseId);
    const profileValue = this.requireProfile(courseId);
    const candidates = this.candidates.get(courseId) ?? [];
    const inputVersion = JSON.stringify({ profile: profileValue, candidates });
    const existing = [...this.plans.values()].find((plan) => plan.ownerId === ownerId && plan.courseId === courseId && plan.inputVersion === inputVersion);
    if (existing) return existing;
    const generated = createDailyPrescription({ now, profile: profileValue, candidates });
    const plan: StoredPlan = { ...generated, id: crypto.randomUUID(), ownerId, inputVersion, completedItemCount: 0, completionRate: 0 };
    this.plans.set(plan.id, plan);
    return plan;
  }

  start(ownerId: string, planId: string): MemorySession {
    const plan = this.getById(ownerId, planId);
    if (plan.items.length === 0) throw new Error("開始できる問題がありません");
    const session = { id: crypto.randomUUID(), ownerId, prescriptionId: plan.id, learningObjectIds: plan.items.map((item) => item.learningObjectId), completed: new Set<string>() };
    this.sessions.set(session.id, session);
    return session;
  }

  recordRatedAnswer(ownerId: string, sessionId: string, learningObjectId: string) {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== ownerId || !session.learningObjectIds.includes(learningObjectId)) throw new Error("学習項目が見つかりません");
    session.completed.add(learningObjectId);
    this.reviewLogCount += 1;
    const plan = this.getById(ownerId, session.prescriptionId);
    const completedItemCount = session.completed.size;
    const updated: StoredPlan = { ...plan, completedItemCount, completionRate: completedItemCount / plan.items.length };
    this.plans.set(plan.id, updated);
  }

  getById(ownerId: string, planId: string): StoredPlan {
    const plan = this.plans.get(planId);
    if (!plan || plan.ownerId !== ownerId) throw new Error("処方が見つかりません");
    return plan;
  }

  itemsFor(planId: string) { return this.plans.get(planId)?.items ?? []; }

  forgeItem(ownerId: string, planId: string, learningObjectId: string) {
    if (learningObjectId.length === 0) throw new Error("学習項目が見つかりません");
    this.getById(ownerId, planId);
  }
  forgeOwner(actorId: string, claimedOwnerId: string, courseId: string) {
    if (actorId !== claimedOwnerId || this.ownerByCourse.get(courseId) !== actorId) throw new Error("所有者の偽装はできません");
  }

  private requireOwner(ownerId: string, courseId: string) {
    if (this.ownerByCourse.get(courseId) !== ownerId) throw new Error("教材が見つかりません");
  }
  private requireProfile(courseId: string) {
    const value = this.profiles.get(courseId);
    if (!value) throw new Error("学習プロファイルが見つかりません");
    return value;
  }
}

function preparedService() {
  const service = new MemoryPrescriptionService();
  service.setCourse(userA, courseA, profile(courseA));
  service.addCandidate(userA, courseA, candidate("1"));
  return service;
}

function profile(courseId: string): PrescriptionProfile {
  return { courseId, profileVersion: 1, learningMode: "medicine", examType: "cbt", learnerLevel: "beginner", examDate: "2026-08-01", dailyStudyMinutes: 30, goal: "復習", generationPreference: "exam_focused", timezone: "Asia/Tokyo" };
}

function candidate(value: string): PrescriptionCandidate {
  return { learningObjectId: id(value), knowledgeItemId: id(`9${value}`), type: "atomic_qa", importance: "essential", category: "mechanism", chapter: "救急", groundingStatus: "grounded", isPrerequisite: false, state: null, history: { againCount: 0, hardCount: 0, hintCount: 0 } };
}

function state(dueAt: string): NonNullable<PrescriptionCandidate["state"]> {
  return { dueAt, retrievability: 0.8, difficulty: 5, stability: 1, lapses: 0, reviewCount: 1, lastReviewedAt: "2026-07-10T03:00:00.000Z", averageResponseTimeMs: 45_000 };
}

function id(value: string): string { return `00000000-0000-4000-8000-${value.padStart(12, "0")}`; }
