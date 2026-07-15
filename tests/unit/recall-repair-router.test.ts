import { describe, expect, it } from "vitest";
import {
  RECALL_REPAIR_ROUTER_VERSION,
  canStartRecallRepair,
  recallRepairTypePreference,
} from "@/features/recall-repair/router";

describe("Grounded Recall Repair routing", () => {
  it("prefers existing cloze then Atomic Q&A for a knowledge gap", () => {
    expect(recallRepairTypePreference.knowledge_gap).toEqual(["cloze", "atomic_qa"]);
  });

  it("routes confusion and causal gaps only to their supported structured forms", () => {
    expect(recallRepairTypePreference.confusion).toEqual(["compare_contrast"]);
    expect(recallRepairTypePreference.causal_gap).toEqual(["cause_effect"]);
  });

  it("does not start a repair question for issue reporting or skip", () => {
    expect(canStartRecallRepair("question_issue")).toBe(false);
    expect(canStartRecallRepair("skip")).toBe(false);
    expect(RECALL_REPAIR_ROUTER_VERSION).toBe("grounded-recall-repair-v1");
  });
});
