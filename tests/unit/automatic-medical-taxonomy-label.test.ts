import { describe, expect, it } from "vitest";
import {
  AUTOMATIC_MEDICAL_TAXONOMY_CLASSIFIER_VERSION,
  classifyMedicalKnowledgeItem,
} from "@/features/medical-taxonomy/automatic-label";

function classify(input: Partial<Parameters<typeof classifyMedicalKnowledgeItem>[0]>) {
  return classifyMedicalKnowledgeItem({ title: "", description: "", sourceExcerpt: "", subjectHint: "", ...input });
}

describe("automatic medical taxonomy labeling", () => {
  it("labels an unspecified cardiovascular item from its own evidence", () => {
    const result = classify({ title: "心拍出量", sourceExcerpt: "心拍出量は心拍数と一回拍出量の積である。" });
    expect(result.needsReview).toBe(false);
    expect(result.assignments).toContainEqual(expect.objectContaining({ dimension: "organ_system", code: "cardiovascular", assignmentRole: "primary" }));
  });

  it("keeps multiple supported systems as primary and secondary labels", () => {
    const result = classify({
      title: "心不全での腎血流とACE阻害薬",
      sourceExcerpt: "心不全では腎血流が低下する。ACE阻害薬は後負荷を下げる。",
    });
    expect(result.assignments).toEqual(expect.arrayContaining([
      expect.objectContaining({ dimension: "organ_system", code: "cardiovascular", assignmentRole: "primary" }),
      expect.objectContaining({ dimension: "organ_system", code: "renal_urinary", assignmentRole: "secondary" }),
      expect.objectContaining({ dimension: "discipline", code: "pharmacology", assignmentRole: "primary" }),
    ]));
  });

  it("does not let a conflicting subject hint override direct source evidence", () => {
    const result = classify({ subjectHint: "腎臓学", title: "心周期", sourceExcerpt: "心室の収縮と拡張を心周期という。" });
    expect(result.assignments).toContainEqual(expect.objectContaining({ dimension: "organ_system", code: "cardiovascular", assignmentRole: "primary" }));
    expect(result.assignments).not.toContainEqual(expect.objectContaining({ dimension: "organ_system", code: "renal_urinary" }));
  });

  it("leaves unsupported content unclassified and requires review", () => {
    const result = classify({ subjectHint: "循環器", title: "学習計画", sourceExcerpt: "毎日短時間で復習する。" });
    expect(result.assignments).toEqual([]);
    expect(result.needsReview).toBe(true);
  });

  it("is stable for identical content and uses a fixed classifier version", () => {
    const input = { title: "糸球体濾過", sourceExcerpt: "腎臓の糸球体で濾過が行われる。", description: "", subjectHint: "腎臓" };
    expect(classifyMedicalKnowledgeItem(input)).toEqual(classifyMedicalKnowledgeItem(input));
    expect(AUTOMATIC_MEDICAL_TAXONOMY_CLASSIFIER_VERSION).toBe("rule:medical-auto-v1");
  });
});
