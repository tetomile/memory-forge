import { z } from "zod";

export const MEDICAL_TAXONOMY_VERSION = "medical-v1" as const;

export const medicalTaxonomyDimensions = [
  "discipline",
  "organ_system",
  "knowledge_kind",
  "clinical_task",
  "exam_relevance",
] as const;

export const medicalTaxonomyDimensionSchema = z.enum(medicalTaxonomyDimensions);
export type MedicalTaxonomyDimension = z.infer<typeof medicalTaxonomyDimensionSchema>;

export const medicalTaxonomyDimensionLabels: Record<MedicalTaxonomyDimension, string> = {
  discipline: "基礎・臨床領域",
  organ_system: "臓器系統",
  knowledge_kind: "知識の種類",
  clinical_task: "臨床タスク",
  exam_relevance: "試験関連性",
};

const disciplineTerms = [
  ["anatomy", "解剖学", "Anatomy"],
  ["physiology", "生理学", "Physiology"],
  ["biochemistry", "生化学", "Biochemistry"],
  ["pathology", "病理学", "Pathology"],
  ["pharmacology", "薬理学", "Pharmacology"],
  ["microbiology_immunology", "微生物学・免疫学", "Microbiology & Immunology"],
  ["epidemiology_public_health", "疫学・公衆衛生", "Epidemiology & Public Health"],
  ["clinical_medicine", "臨床医学", "Clinical Medicine"],
] as const;

const organSystemTerms = [
  ["general", "総論", "General"],
  ["cardiovascular", "循環器", "Cardiovascular"],
  ["respiratory", "呼吸器", "Respiratory"],
  ["gastrointestinal", "消化管", "Gastrointestinal"],
  ["hepatobiliary_pancreatic", "肝胆膵", "Hepatobiliary & Pancreatic"],
  ["renal_urinary", "腎・尿路", "Renal & Urinary"],
  ["endocrine_metabolic", "内分泌・代謝", "Endocrine & Metabolic"],
  ["hematology_oncology", "血液・腫瘍", "Hematology & Oncology"],
  ["neurology", "神経", "Neurology"],
  ["psychiatry", "精神", "Psychiatry"],
  ["musculoskeletal_rheumatology", "運動器・膠原病", "Musculoskeletal & Rheumatology"],
  ["dermatology", "皮膚", "Dermatology"],
  ["infectious_disease", "感染症", "Infectious Disease"],
  ["reproductive_obstetrics_gynecology", "生殖・産婦人科", "Reproductive, Obstetrics & Gynecology"],
  ["pediatrics", "小児", "Pediatrics"],
  ["geriatrics", "老年", "Geriatrics"],
  ["emergency_critical_care", "救急・集中治療", "Emergency & Critical Care"],
  ["surgery_perioperative", "外科・周術期", "Surgery & Perioperative"],
  ["ophthalmology", "眼科", "Ophthalmology"],
  ["otolaryngology", "耳鼻咽喉科", "Otolaryngology"],
] as const;

const knowledgeKindTerms = [
  ["definition", "定義", "Definition"],
  ["anatomy_structure", "解剖・構造", "Anatomy & Structure"],
  ["physiology_relationship", "生理学的関係", "Physiological Relationship"],
  ["mechanism_pathophysiology", "機序・病態生理", "Mechanism & Pathophysiology"],
  ["etiology_risk_factor", "原因・危険因子", "Etiology & Risk Factor"],
  ["symptom_sign", "症状・徴候", "Symptom & Sign"],
  ["diagnostic_criteria", "診断基準", "Diagnostic Criteria"],
  ["differential_diagnosis", "鑑別診断", "Differential Diagnosis"],
  ["test_selection", "検査選択", "Test Selection"],
  ["test_interpretation", "検査解釈", "Test Interpretation"],
  ["severity_classification", "重症度・分類", "Severity & Classification"],
  ["treatment_principle", "治療原則", "Treatment Principle"],
  ["first_line_treatment", "第一選択治療", "First-line Treatment"],
  ["initial_management", "初期対応", "Initial Management"],
  ["contraindication", "禁忌", "Contraindication"],
  ["adverse_effect", "有害事象", "Adverse Effect"],
  ["complication", "合併症", "Complication"],
  ["prognosis", "予後", "Prognosis"],
  ["prevention_screening", "予防・スクリーニング", "Prevention & Screening"],
  ["numeric_threshold", "数値・閾値", "Numeric Threshold"],
  ["procedure", "手技", "Procedure"],
  ["emergency_action", "緊急対応", "Emergency Action"],
] as const;

const clinicalTaskTerms = [
  ["recall_fact", "事実を想起する", "Recall Fact"],
  ["explain_mechanism", "機序を説明する", "Explain Mechanism"],
  ["recognize_pattern", "パターンを認識する", "Recognize Pattern"],
  ["interpret_data", "データを解釈する", "Interpret Data"],
  ["build_differential", "鑑別を構築する", "Build Differential"],
  ["choose_next_test", "次の検査を選ぶ", "Choose Next Test"],
  ["choose_management", "対応を選ぶ", "Choose Management"],
  ["assess_safety", "安全性を評価する", "Assess Safety"],
] as const;

const examRelevanceTerms = [
  ["cbt", "CBT", "CBT"],
  ["japanese_national_exam", "医師国家試験", "Japanese National Medical Exam"],
  ["in_school_exam", "学内試験", "In-school Exam"],
  ["usmle", "USMLE", "USMLE"],
  ["general_medicine", "医学一般", "General Medicine"],
] as const;

export const medicalTaxonomyCodes = {
  discipline: disciplineTerms.map(([code]) => code),
  organ_system: organSystemTerms.map(([code]) => code),
  knowledge_kind: knowledgeKindTerms.map(([code]) => code),
  clinical_task: clinicalTaskTerms.map(([code]) => code),
  exam_relevance: examRelevanceTerms.map(([code]) => code),
} as const;

export const disciplineCodeSchema = z.enum(medicalTaxonomyCodes.discipline);
export const organSystemCodeSchema = z.enum(medicalTaxonomyCodes.organ_system);
export const knowledgeKindCodeSchema = z.enum(medicalTaxonomyCodes.knowledge_kind);
export const clinicalTaskCodeSchema = z.enum(medicalTaxonomyCodes.clinical_task);
export const examRelevanceCodeSchema = z.enum(medicalTaxonomyCodes.exam_relevance);

export const medicalTaxonomyCodeSchema = z.union([
  disciplineCodeSchema,
  organSystemCodeSchema,
  knowledgeKindCodeSchema,
  clinicalTaskCodeSchema,
  examRelevanceCodeSchema,
]);
export type MedicalTaxonomyCode = z.infer<typeof medicalTaxonomyCodeSchema>;

export type MedicalTaxonomyDefinition = {
  version: typeof MEDICAL_TAXONOMY_VERSION;
  dimension: MedicalTaxonomyDimension;
  code: MedicalTaxonomyCode;
  labelJa: string;
  labelEn: string;
  description: string;
  sortOrder: number;
  isActive: true;
};

function dimensionDefinitions(
  dimension: MedicalTaxonomyDimension,
  terms: readonly (readonly [MedicalTaxonomyCode, string, string])[],
): MedicalTaxonomyDefinition[] {
  return terms.map(([code, labelJa, labelEn], index) => ({
    version: MEDICAL_TAXONOMY_VERSION,
    dimension,
    code,
    labelJa,
    labelEn,
    description: `${labelJa}に該当する医学知識を分類します。`,
    sortOrder: index + 1,
    isActive: true,
  }));
}

export const medicalTaxonomyTerms = [
  ...dimensionDefinitions("discipline", disciplineTerms),
  ...dimensionDefinitions("organ_system", organSystemTerms),
  ...dimensionDefinitions("knowledge_kind", knowledgeKindTerms),
  ...dimensionDefinitions("clinical_task", clinicalTaskTerms),
  ...dimensionDefinitions("exam_relevance", examRelevanceTerms),
] as const satisfies readonly MedicalTaxonomyDefinition[];

export function medicalTaxonomyTermKey(dimension: MedicalTaxonomyDimension, code: MedicalTaxonomyCode): string {
  return `${MEDICAL_TAXONOMY_VERSION}:${dimension}:${code}`;
}
