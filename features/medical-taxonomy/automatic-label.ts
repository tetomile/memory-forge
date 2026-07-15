import type { MedicalTaxonomyCode } from "@/features/medical-taxonomy/definitions";

export const AUTOMATIC_MEDICAL_TAXONOMY_CLASSIFIER_VERSION = "rule:medical-auto-v1" as const;

type AutomaticTaxonomyDimension = "discipline" | "organ_system";

export type AutomaticMedicalTaxonomyAssignment = {
  dimension: AutomaticTaxonomyDimension;
  code: MedicalTaxonomyCode;
  assignmentRole: "primary" | "secondary";
  confidence: number;
};

export type AutomaticMedicalTaxonomyLabeling = {
  assignments: readonly AutomaticMedicalTaxonomyAssignment[];
  needsReview: boolean;
};

export type AutomaticMedicalTaxonomyInput = {
  title: string;
  description: string;
  sourceExcerpt: string;
  subjectHint: string;
};

type Rule = {
  code: MedicalTaxonomyCode;
  terms: readonly string[];
};

const organSystemRules: readonly Rule[] = [
  { code: "cardiovascular", terms: ["心周期", "心拍", "心室", "心房", "心筋", "心不全", "心拍出量", "前負荷", "後負荷", "循環", "冠動脈", "血圧", "動脈", "静脈"] },
  { code: "renal_urinary", terms: ["腎臓", "腎", "腎血流", "糸球体", "ネフロン", "尿細管", "利尿", "尿量", "クレアチニン"] },
  { code: "respiratory", terms: ["呼吸", "肺", "気道", "換気", "酸素分圧", "二酸化炭素分圧"] },
  { code: "endocrine_metabolic", terms: ["内分泌", "甲状腺", "インスリン", "血糖", "代謝", "副腎"] },
  { code: "neurology", terms: ["神経", "脳", "脊髄", "ニューロン", "てんかん"] },
  { code: "gastrointestinal", terms: ["消化管", "胃", "腸", "食道", "小腸", "大腸"] },
  { code: "hepatobiliary_pancreatic", terms: ["肝臓", "胆", "膵", "bilirubin", "ビリルビン"] },
  { code: "hematology_oncology", terms: ["血液", "貧血", "白血球", "血小板", "腫瘍"] },
  { code: "infectious_disease", terms: ["感染", "細菌", "ウイルス", "抗菌"] },
];

const disciplineRules: readonly Rule[] = [
  { code: "pharmacology", terms: ["薬理", "薬剤", "薬物", "投与", "作動薬", "拮抗薬", "阻害薬", "受容体", "ace", "β遮断"] },
  { code: "physiology", terms: ["生理", "心周期", "心拍出量", "前負荷", "後負荷", "恒常性", "換気", "糸球体濾過"] },
  { code: "pathology", terms: ["病理", "病態", "炎症", "壊死", "線維化"] },
  { code: "anatomy", terms: ["解剖", "構造", "解剖学的"] },
  { code: "biochemistry", terms: ["生化学", "酵素", "代謝経路", "アミノ酸"] },
];

/**
 * Labels one generated Knowledge Item from its own grounded text. The optional
 * course subject can only break a tie among labels already supported by that
 * text; it must never introduce or override a conflicting label.
 */
export function classifyMedicalKnowledgeItem(
  input: AutomaticMedicalTaxonomyInput,
): AutomaticMedicalTaxonomyLabeling {
  const evidence = normalize([input.title, input.description, input.sourceExcerpt].join("\n"));
  const hint = normalize(input.subjectHint);
  const organSystem = classifyDimension("organ_system", organSystemRules, evidence, hint);
  const discipline = classifyDimension("discipline", disciplineRules, evidence, hint);
  const assignments = [...organSystem, ...discipline];

  return {
    assignments,
    // A subject hint alone is deliberately insufficient: leave the item
    // unclassified and send it to the existing review path instead.
    needsReview: assignments.length === 0,
  };
}

function classifyDimension(
  dimension: AutomaticTaxonomyDimension,
  rules: readonly Rule[],
  evidence: string,
  hint: string,
): AutomaticMedicalTaxonomyAssignment[] {
  const candidates = rules
    .map((rule) => ({
      code: rule.code,
      matches: rule.terms.filter((term) => evidence.includes(normalize(term))).length,
      hinted: rule.terms.some((term) => hint.includes(normalize(term))),
    }))
    .filter((candidate) => candidate.matches > 0)
    .map((candidate) => ({
      ...candidate,
      // Hints only influence candidates with source support, so a mistaken
      // course subject cannot turn a cardiac item into a renal item.
      confidence: Math.min(0.97, 0.78 + (candidate.matches * 0.09) + (candidate.hinted ? 0.08 : 0)),
    }))
    .sort((left, right) => right.confidence - left.confidence || left.code.localeCompare(right.code));

  return candidates.map((candidate, index) => ({
    dimension,
    code: candidate.code,
    assignmentRole: index === 0 ? "primary" : "secondary",
    confidence: Number(candidate.confidence.toFixed(3)),
  }));
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja-JP");
}
