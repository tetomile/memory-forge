import type { LearningContentProvider } from "@/features/ai/provider";
import { detectCausalEvidence } from "@/features/cause-effect/validation";
import { detectComparisonEvidence } from "@/features/compare-contrast/validation";
import { evaluateGrounding, type GroundingStatus } from "@/features/grounding/quality";
import { parseAndGroundLearningObjects, parseLearningObjectValidation } from "@/features/learning/grounding";
import { validateLearningObjectQuality } from "@/features/learning/quality";
import { learningObjectCandidateSchema, type LearningObjectCandidate, type LearningObjectType } from "@/features/learning/schema";
import type { LearningKnowledgeSource, LearningObjectGenerationInput, LearningObjectRegenerationInput, LearningObjectValidationInput } from "@/features/learning/types";
import { routeQuestionType } from "@/features/question-router/router";
import type { QuestionRouteInput, QuestionRouteReasonCode } from "@/features/question-router/schema";

export const MEDICAL_GENERATION_BENCHMARK_VERSION = "medical-generation-benchmark-v1" as const;

type BenchmarkCard =
  | { kind: "atomic_qa" | "cloze"; prompt: string; answer: string; explanation: string }
  | { kind: "cause_effect"; prompt: string; answer: string; explanation: string; direction: "cause_to_effect" | "effect_to_cause"; cause: string; effect: string }
  | { kind: "compare_contrast"; prompt: string; answer: string; explanation: string; comparisonMode: "similarities_and_differences" | "differences_only" | "choose_distinguishing_feature"; subjectA: string; subjectB: string; comparisonAxes: ["mechanism" | "symptoms" | "tests" | "treatment", "mechanism" | "symptoms" | "tests" | "treatment"]; expectedSimilarities: readonly { axis: "mechanism" | "symptoms" | "tests" | "treatment"; sharedFeature: string }[]; expectedDifferences: readonly { axis: "mechanism" | "symptoms" | "tests" | "treatment"; subjectAFeature: string; subjectBFeature: string }[] };

export type MedicalBenchmarkCase = {
  caseId: string;
  sourceText: string;
  learningMode: "medicine" | "general";
  taxonomy: QuestionRouteInput["taxonomyAssignments"];
  category: QuestionRouteInput["category"];
  manualOverride?: "cause_effect" | "compare_contrast";
  causalEvidenceOverride?: QuestionRouteInput["causalEvidence"];
  comparisonEvidenceOverride?: QuestionRouteInput["comparisonEvidence"];
  expectedQuestionType: LearningObjectType;
  expectedFallback: boolean;
  expectedGroundingStatus: GroundingStatus;
  expectedReasonCodes: readonly QuestionRouteReasonCode[];
  sourceAvailable?: boolean;
  duplicateCandidate?: boolean;
  existingObjects?: QuestionRouteInput["existingObjects"];
  card: BenchmarkCard;
};

type BenchmarkCaseResult = {
  caseId: string;
  passed: boolean;
  failureCodes: string[];
  selectedQuestionType: LearningObjectType;
  usedFallback: boolean;
  schemaValid: boolean;
  groundingStatus: GroundingStatus | null;
};

export type MedicalBenchmarkReport = {
  version: typeof MEDICAL_GENERATION_BENCHMARK_VERSION;
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  routeAccuracy: number;
  fallbackAccuracy: number;
  schemaValidityRate: number;
  groundingPassRate: number;
  failureCodes: Record<string, number>;
  questionTypeBreakdown: Record<LearningObjectType, { total: number; passed: number; failed: number }>;
  cases: BenchmarkCaseResult[];
};

const CONFIRMED = { assignmentRole: "primary", assignmentSource: "user", reviewStatus: "confirmed" } as const;

function taxonomy(organSystem: string, knowledgeKind: string, clinicalTask = "recall_fact"): QuestionRouteInput["taxonomyAssignments"] {
  return [
    { ...CONFIRMED, dimension: "organ_system", code: organSystem },
    { ...CONFIRMED, dimension: "knowledge_kind", code: knowledgeKind },
    { ...CONFIRMED, dimension: "clinical_task", code: clinicalTask },
  ];
}

const noTaxonomy: QuestionRouteInput["taxonomyAssignments"] = [];

export const medicalGenerationBenchmarkCases: readonly MedicalBenchmarkCase[] = [
  { caseId: "atomic-cardiovascular-v1", sourceText: "左心不全では肺うっ血が呼吸困難の原因となる。", learningMode: "medicine", taxonomy: taxonomy("cardiovascular", "test_selection"), category: "mechanism", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explanation_required"], card: { kind: "atomic_qa", prompt: "左心不全で肺うっ血により生じる症状は何ですか。", answer: "呼吸困難", explanation: "根拠文章では肺うっ血が呼吸困難の原因とされています。" } },
  { caseId: "atomic-respiratory-v1", sourceText: "喘息では気道の可逆的狭窄が呼気性喘鳴に関与する。", learningMode: "medicine", taxonomy: taxonomy("respiratory", "test_selection"), category: "feature", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explanation_required"], card: { kind: "atomic_qa", prompt: "喘息の気道の可逆的狭窄に関与する呼吸所見は何ですか。", answer: "呼気性喘鳴", explanation: "根拠文章で可逆的狭窄と呼気性喘鳴の関係が示されています。" } },
  { caseId: "cloze-renal-urinary-v1", sourceText: "近位尿細管では濾過されたナトリウムの多くが再吸収される。", learningMode: "medicine", taxonomy: taxonomy("renal_urinary", "definition"), category: "definition", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["definition_recall"], card: { kind: "cloze", prompt: "腎臓で濾過されたナトリウムの多くは{{blank}}で再吸収される。", answer: "近位尿細管", explanation: "根拠文章は再吸収部位を近位尿細管と示しています。" } },
  { caseId: "cloze-endocrine-metabolic-v1", sourceText: "インスリンは骨格筋へのグルコース取り込みを促進する。", learningMode: "medicine", taxonomy: taxonomy("endocrine_metabolic", "definition"), category: "definition", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["definition_recall"], card: { kind: "cloze", prompt: "インスリンは骨格筋への{{blank}}取り込みを促進する。", answer: "グルコース", explanation: "根拠文章に骨格筋へのグルコース取り込みとあります。" } },
  { caseId: "cloze-neurology-v1", sourceText: "髄鞘は神経伝導を速める。", learningMode: "medicine", taxonomy: taxonomy("neurology", "definition"), category: "definition", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["definition_recall"], card: { kind: "cloze", prompt: "神経線維を覆う髄鞘は神経細胞の情報伝達で{{blank}}を速める。", answer: "神経伝導", explanation: "根拠文章で髄鞘の機能は神経伝導を速めることです。" } },
  { caseId: "cloze-gastrointestinal-v1", sourceText: "胃壁細胞は胃酸を分泌する。", learningMode: "medicine", taxonomy: taxonomy("gastrointestinal", "definition"), category: "definition", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["definition_recall"], card: { kind: "cloze", prompt: "胃の壁細胞は食物を消化するために必要な{{blank}}を分泌する。", answer: "胃酸", explanation: "根拠文章に胃壁細胞による胃酸分泌が示されています。" } },
  { caseId: "cause-effect-physiology-v1", sourceText: "血管抵抗の増加により左室後負荷が増加する。", learningMode: "medicine", taxonomy: taxonomy("cardiovascular", "physiology_relationship", "explain_mechanism"), category: "mechanism", expectedQuestionType: "cause_effect", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["causal_relationship_supported"], card: { kind: "cause_effect", direction: "cause_to_effect", cause: "血管抵抗の増加", effect: "左室後負荷が増加する", prompt: "血管抵抗の増加により何が起こりますか。", answer: "左室後負荷が増加する", explanation: "根拠文章は血管抵抗増加から左室後負荷増加への因果関係を示します。" } },
  { caseId: "effect-cause-pathology-v1", sourceText: "組織虚血は血流低下により生じる。", learningMode: "medicine", taxonomy: taxonomy("general", "mechanism_pathophysiology", "explain_mechanism"), category: "mechanism", expectedQuestionType: "cause_effect", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["causal_relationship_supported"], card: { kind: "cause_effect", direction: "effect_to_cause", cause: "血流低下", effect: "組織虚血", prompt: "組織虚血を生じさせる原因は何ですか。", answer: "血流低下", explanation: "根拠文章は組織虚血が血流低下によって生じると示します。" } },
  { caseId: "cause-effect-pharmacology-v1", sourceText: "受容体遮断により心拍数が低下する。", learningMode: "medicine", taxonomy: taxonomy("cardiovascular", "adverse_effect", "explain_mechanism"), category: "mechanism", expectedQuestionType: "cause_effect", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["causal_relationship_supported"], card: { kind: "cause_effect", direction: "cause_to_effect", cause: "受容体遮断", effect: "心拍数が低下する", prompt: "受容体遮断により生じる変化は何ですか。", answer: "心拍数が低下する", explanation: "根拠文章は受容体遮断と心拍数低下の因果を示します。" } },
  { caseId: "compare-similarities-differences-v1", sourceText: "喘息と慢性閉塞性肺疾患を比較すると、いずれも気流制限を示す。症状では喘息は変動性、慢性閉塞性肺疾患は持続性で異なる。治療では喘息は吸入ステロイド、慢性閉塞性肺疾患は気管支拡張薬で異なる。", learningMode: "medicine", taxonomy: taxonomy("respiratory", "differential_diagnosis", "recognize_pattern"), category: "comparison", expectedQuestionType: "compare_contrast", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explicit_comparison_supported", "shared_axes_supported"], card: { kind: "compare_contrast", comparisonMode: "similarities_and_differences", subjectA: "喘息", subjectB: "慢性閉塞性肺疾患", comparisonAxes: ["symptoms", "treatment"], expectedSimilarities: [{ axis: "symptoms", sharedFeature: "気流制限" }], expectedDifferences: [{ axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" }, { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" }], prompt: "喘息と慢性閉塞性肺疾患の症状・治療における共通点と相違点を答えてください。", answer: "気流制限", explanation: "根拠文章は共通の気流制限と症状・治療の相違を示します。" } },
  { caseId: "compare-differences-only-v1", sourceText: "1型糖尿病と2型糖尿病を比較すると、いずれも高血糖を示す。機序では1型糖尿病は自己免疫性β細胞破壊、2型糖尿病はインスリン抵抗性で異なる。治療では1型糖尿病はインスリン補充、2型糖尿病は生活習慣介入で異なる。", learningMode: "medicine", taxonomy: taxonomy("endocrine_metabolic", "differential_diagnosis", "recognize_pattern"), category: "comparison", expectedQuestionType: "compare_contrast", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explicit_comparison_supported", "shared_axes_supported"], card: { kind: "compare_contrast", comparisonMode: "differences_only", subjectA: "1型糖尿病", subjectB: "2型糖尿病", comparisonAxes: ["mechanism", "treatment"], expectedSimilarities: [], expectedDifferences: [{ axis: "mechanism", subjectAFeature: "自己免疫性β細胞破壊", subjectBFeature: "インスリン抵抗性" }, { axis: "treatment", subjectAFeature: "インスリン補充", subjectBFeature: "生活習慣介入" }], prompt: "1型糖尿病と2型糖尿病の機序と治療の相違点を答えてください。", answer: "自己免疫性β細胞破壊", explanation: "根拠文章では機序と治療が両者で異なると示されています。" } },
  { caseId: "compare-distinguishing-feature-v1", sourceText: "腎前性腎障害と急性尿細管障害を比較すると、検査では腎前性腎障害は尿中ナトリウム低値、急性尿細管障害は尿中ナトリウム高値で異なる。症状ではいずれも尿量低下を示す。識別点は尿中ナトリウムである。", learningMode: "medicine", taxonomy: taxonomy("renal_urinary", "differential_diagnosis", "recognize_pattern"), category: "comparison", expectedQuestionType: "compare_contrast", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explicit_comparison_supported", "distinguishing_feature_required"], card: { kind: "compare_contrast", comparisonMode: "choose_distinguishing_feature", subjectA: "腎前性腎障害", subjectB: "急性尿細管障害", comparisonAxes: ["tests", "symptoms"], expectedSimilarities: [], expectedDifferences: [{ axis: "tests", subjectAFeature: "尿中ナトリウム低値", subjectBFeature: "尿中ナトリウム高値" }, { axis: "symptoms", subjectAFeature: "尿量低下", subjectBFeature: "尿量低下" }], prompt: "腎前性腎障害と急性尿細管障害を識別する検査所見は何ですか。", answer: "尿中ナトリウム低値", explanation: "根拠文章は尿中ナトリウムを識別点として示します。" } },
  { caseId: "fallback-causal-evidence-missing-v1", sourceText: "酸素化の低下がみられる。", learningMode: "medicine", taxonomy: taxonomy("respiratory", "mechanism_pathophysiology", "explain_mechanism"), category: "mechanism", manualOverride: "cause_effect", expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["causal_evidence_missing", "cause_effect_fallback_to_atomic"], card: { kind: "atomic_qa", prompt: "根拠文章でみられる低下は何ですか。", answer: "酸素化", explanation: "根拠文章で確認できるのは酸素化低下という事実です。" } },
  { caseId: "fallback-association-only-v1", sourceText: "高血圧は腎疾患と関連する。", learningMode: "medicine", taxonomy: taxonomy("renal_urinary", "etiology_risk_factor", "explain_mechanism"), category: "mechanism", manualOverride: "cause_effect", expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["association_only", "cause_effect_fallback_to_atomic"], card: { kind: "atomic_qa", prompt: "根拠文章で高血圧と関連するとされる疾患は何ですか。", answer: "腎疾患", explanation: "根拠文章は関連を示すだけで因果を示していません。" } },
  { caseId: "fallback-causal-direction-ambiguous-v1", sourceText: "発熱は炎症により生じる。", learningMode: "medicine", taxonomy: taxonomy("general", "mechanism_pathophysiology", "explain_mechanism"), category: "mechanism", manualOverride: "cause_effect", causalEvidenceOverride: { status: "ambiguous", direction: null }, expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["causal_direction_ambiguous", "cause_effect_fallback_to_atomic"], card: { kind: "atomic_qa", prompt: "根拠文章で発熱を生じさせる要因は何ですか。", answer: "炎症", explanation: "根拠文章では因果方向の専用問題に必要な一意性を確認できません。" } },
  { caseId: "fallback-comparison-subject-missing-v1", sourceText: "呼吸器疾患では症状と治療を比較する。", learningMode: "medicine", taxonomy: taxonomy("respiratory", "differential_diagnosis", "recognize_pattern"), category: "comparison", manualOverride: "compare_contrast", comparisonEvidenceOverride: { status: "missing_subject", subjectA: null, subjectB: null, axes: [], recommendedMode: null }, expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["comparison_subject_missing", "compare_contrast_fallback_to_atomic"], card: { kind: "atomic_qa", prompt: "根拠文章で比較する項目は何ですか。", answer: "症状と治療", explanation: "根拠文章には2つの比較対象が示されていません。" } },
  { caseId: "fallback-comparison-axis-mismatch-v1", sourceText: "喘息とCOPDを比較すると、症状では喘息は変動性、COPDは持続性で異なる。", learningMode: "medicine", taxonomy: taxonomy("respiratory", "differential_diagnosis", "recognize_pattern"), category: "comparison", manualOverride: "compare_contrast", expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["comparison_axis_mismatch", "compare_contrast_fallback_to_atomic"], card: { kind: "atomic_qa", prompt: "根拠文章で喘息に示される症状の特徴は何ですか。", answer: "変動性", explanation: "比較専用問題に必要な複数の比較軸がありません。" } },
  { caseId: "answer-leak-rejected-v1", sourceText: "腎臓はエリスロポエチンを分泌する。", learningMode: "medicine", taxonomy: taxonomy("renal_urinary", "test_selection"), category: "definition", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "answer_leak", expectedReasonCodes: ["explanation_required"], card: { kind: "atomic_qa", prompt: "腎臓はエリスロポエチンを分泌する。何を分泌しますか。", answer: "エリスロポエチン", explanation: "答えが問題文に露出しているため拒否対象です。" } },
  { caseId: "source-missing-v1", sourceText: "甲状腺ホルモンは基礎代謝を高める。", learningMode: "medicine", taxonomy: taxonomy("endocrine_metabolic", "test_selection"), category: "mechanism", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "missing_source", expectedReasonCodes: ["explanation_required"], sourceAvailable: false, card: { kind: "atomic_qa", prompt: "甲状腺ホルモンが高める代謝は何ですか。", answer: "基礎代謝", explanation: "根拠が保存されていない場合は問題を公開しません。" } },
  { caseId: "duplicate-control-v1", sourceText: "血圧を測定する基本単位はmmHgである。", learningMode: "medicine", taxonomy: taxonomy("cardiovascular", "numeric_threshold"), category: "number", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "duplicate_candidate", expectedReasonCodes: ["numeric_recall"], duplicateCandidate: true, existingObjects: [{ id: "d0000000-0000-4000-8000-000000000001", type: "cloze", status: "draft", userEdited: false, userConfirmed: false, hasReviewHistory: false }], card: { kind: "cloze", prompt: "血圧を測定する基本単位は{{blank}}で表す。", answer: "mmHg", explanation: "既存の同形式問題があるため重複候補として扱います。" } },
  { caseId: "generic-mode-fallback-v1", sourceText: "光合成では光エネルギーが化学エネルギーへ変換される。", learningMode: "general", taxonomy: noTaxonomy, category: "other", expectedQuestionType: "atomic_qa", expectedFallback: true, expectedGroundingStatus: "grounded", expectedReasonCodes: ["taxonomy_missing", "generic_mode_fallback"], card: { kind: "atomic_qa", prompt: "光合成で変換されるエネルギーの形は何ですか。", answer: "化学エネルギー", explanation: "汎用モードでも根拠文章に限って出題します。" } },
  { caseId: "atomic-pathology-v1", sourceText: "壊死では細胞膜の破綻がみられる。", learningMode: "medicine", taxonomy: taxonomy("general", "test_selection"), category: "mechanism", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explanation_required"], card: { kind: "atomic_qa", prompt: "壊死でみられる細胞の構造変化は何ですか。", answer: "細胞膜の破綻", explanation: "根拠文章は壊死で細胞膜が破綻すると示します。" } },
  { caseId: "cloze-pharmacology-v1", sourceText: "β遮断薬はβ受容体を遮断する。", learningMode: "medicine", taxonomy: taxonomy("general", "definition"), category: "definition", expectedQuestionType: "cloze", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["definition_recall"], card: { kind: "cloze", prompt: "β遮断薬の主作用は標的である{{blank}}を遮断することである。", answer: "β受容体", explanation: "根拠文章はβ遮断薬がβ受容体を遮断すると示します。" } },
  { caseId: "atomic-gastrointestinal-v1", sourceText: "胆汁酸は脂質の消化を助ける。", learningMode: "medicine", taxonomy: taxonomy("gastrointestinal", "test_selection"), category: "mechanism", expectedQuestionType: "atomic_qa", expectedFallback: false, expectedGroundingStatus: "grounded", expectedReasonCodes: ["explanation_required"], card: { kind: "atomic_qa", prompt: "胆汁酸が助ける消化対象は何ですか。", answer: "脂質", explanation: "根拠文章は胆汁酸が脂質の消化を助けると示します。" } },
] as const;

class DeterministicBenchmarkProvider implements LearningContentProvider {
  private readonly cases = new Map(medicalGenerationBenchmarkCases.map((entry) => [entry.caseId, entry]));

  extractKnowledgeItems(): Promise<unknown> {
    return Promise.resolve({ items: [] });
  }

  generateLearningObjects(input: LearningObjectGenerationInput): Promise<unknown> {
    return Promise.resolve({ objects: [candidateForCase(this.requireCase(input.source), input.source)] });
  }

  validateLearningObjects(input: LearningObjectValidationInput): Promise<unknown> {
    return Promise.resolve({ results: input.candidates.map((candidate) => ({ localId: candidate.localId, verdict: "valid", issues: [] })) });
  }

  regenerateLearningObject(input: LearningObjectRegenerationInput): Promise<unknown> {
    return Promise.resolve({ objects: [candidateForCase(this.requireCase(input.source), input.source)] });
  }

  private requireCase(source: LearningKnowledgeSource): MedicalBenchmarkCase {
    const entry = this.cases.get(source.title);
    if (!entry) throw new Error(`Unknown medical benchmark case: ${source.title}`);
    return entry;
  }
}

export async function runMedicalGenerationBenchmark(): Promise<MedicalBenchmarkReport> {
  const provider = new DeterministicBenchmarkProvider();
  const results: BenchmarkCaseResult[] = [];
  for (const entry of medicalGenerationBenchmarkCases) {
    const source = sourceForCase(entry, results.length + 1);
    const route = routeQuestionType(routeInputForCase(entry));
    const failureCodes: string[] = [];
    if (route.selectedQuestionType !== entry.expectedQuestionType) failureCodes.push("route_question_type_mismatch");
    if (route.usedFallback !== entry.expectedFallback) failureCodes.push("fallback_mismatch");
    for (const reason of entry.expectedReasonCodes) {
      if (!route.reasonCodes.includes(reason)) failureCodes.push(`missing_reason:${reason}`);
    }

    let candidate: LearningObjectCandidate | null = null;
    try {
      const raw = await provider.generateLearningObjects({ source, purpose: "initial", forceType: route.selectedQuestionType });
      const candidates = parseAndGroundLearningObjects(raw, source);
      parseLearningObjectValidation(await provider.validateLearningObjects({ source, candidates }), candidates);
      candidate = candidates[0] ?? null;
      if (!candidate) failureCodes.push("schema_invalid");
    } catch {
      failureCodes.push("schema_invalid");
    }

    let groundingStatus: GroundingStatus | null = null;
    if (candidate) {
      const qualityIssues = validateLearningObjectQuality(candidate, source);
      const qualityStatus = qualityIssues.some((issue) => issue.severity === "reject")
        ? "rejected" as const
        : qualityIssues.length > 0 ? "needs_review" as const : "valid" as const;
      const sourceAvailable = entry.sourceAvailable !== false;
      groundingStatus = evaluateGrounding({
        sourceDocumentId: source.sourceDocumentId,
        sourceDocument: sourceAvailable ? { id: source.sourceDocumentId, pageCount: 1 } : null,
        sourceChunkIds: source.sourceChunkIds,
        sourceChunks: sourceAvailable ? [{ id: source.sourceChunkIds[0] ?? "", documentId: source.sourceDocumentId, pageStart: 1, pageEnd: 1, rawContent: entry.sourceText }] : [],
        sourcePageStart: source.sourcePageStart,
        sourcePageEnd: source.sourcePageEnd,
        sourceExcerpt: source.sourceExcerpt,
        prompt: candidate.prompt,
        answer: candidate.answer,
        acceptedAnswers: candidate.acceptedAnswers,
        validationStatus: qualityStatus,
        status: "approved",
        duplicateCandidate: entry.duplicateCandidate === true,
        userEditedAfterCheck: false,
        type: candidate.type,
        direction: candidate.direction,
        cause: candidate.cause,
        effect: candidate.effect,
        comparisonMode: candidate.comparisonMode,
        subjectA: candidate.subjectA,
        subjectB: candidate.subjectB,
        comparisonAxes: candidate.comparisonAxes,
        expectedSimilarities: candidate.expectedSimilarities,
        expectedDifferences: candidate.expectedDifferences,
      }).groundingStatus;
      if (groundingStatus !== entry.expectedGroundingStatus) failureCodes.push(`grounding_status_mismatch:${groundingStatus}`);
    }

    results.push({
      caseId: entry.caseId,
      passed: failureCodes.length === 0,
      failureCodes,
      selectedQuestionType: route.selectedQuestionType,
      usedFallback: route.usedFallback,
      schemaValid: candidate !== null,
      groundingStatus,
    });
  }
  return summarize(results);
}

function routeInputForCase(entry: MedicalBenchmarkCase): QuestionRouteInput {
  return {
    learningMode: entry.learningMode,
    examType: entry.learningMode === "medicine" ? "general_medicine" : "custom",
    learnerLevel: "intermediate",
    generationPreference: "balanced",
    category: entry.category,
    importance: "important",
    descriptionLength: 80,
    sourceExcerptLength: entry.sourceText.length,
    hasMultiplePoints: false,
    taxonomyAssignments: [...entry.taxonomy],
    existingObjects: entry.existingObjects ? [...entry.existingObjects] : [],
    manualOverride: entry.manualOverride ?? null,
    causalEvidence: entry.causalEvidenceOverride ?? detectCausalEvidence(entry.sourceText),
    comparisonEvidence: entry.comparisonEvidenceOverride ?? detectComparisonEvidence(entry.sourceText),
  };
}

function sourceForCase(entry: MedicalBenchmarkCase, index: number): LearningKnowledgeSource {
  const suffix = String(index).padStart(12, "0");
  return {
    id: `10000000-0000-4000-8000-${suffix}`,
    courseId: "11000000-0000-4000-8000-000000000001",
    courseTitle: "Medical generation benchmark",
    title: entry.caseId,
    description: "Original deterministic benchmark source.",
    category: entry.category,
    importance: "important",
    estimatedDifficulty: 0.5,
    aiConfidence: 0.9,
    status: "approved",
    sourceDocumentId: "12000000-0000-4000-8000-000000000001",
    sourceFilename: "medical-generation-benchmark-v1.pdf",
    sourceStoragePath: "benchmark/medical-generation-benchmark-v1.pdf",
    sourcePageStart: 1,
    sourcePageEnd: 1,
    sourceExcerpt: entry.sourceText,
    sourceChunkIds: [`13000000-0000-4000-8000-${suffix}`],
    updatedAt: "2026-07-14T00:00:00.000Z",
  };
}

function candidateForCase(entry: MedicalBenchmarkCase, source: LearningKnowledgeSource): LearningObjectCandidate {
  const base = {
    localId: entry.caseId.replace(/[^A-Za-z0-9_-]/gu, "-").slice(0, 64),
    prompt: entry.card.prompt,
    answer: entry.card.answer,
    acceptedAnswers: [],
    explanation: entry.card.explanation,
    hint: null,
    misconception: null,
    importance: source.importance,
    estimatedDifficulty: source.estimatedDifficulty,
    aiConfidence: source.aiConfidence,
    sourceDocumentId: source.sourceDocumentId,
    sourcePageStart: source.sourcePageStart,
    sourcePageEnd: source.sourcePageEnd,
    sourceExcerpt: source.sourceExcerpt,
    sourceChunkIds: source.sourceChunkIds,
  };
  if (entry.card.kind === "cause_effect") {
    return learningObjectCandidateSchema.parse({ ...base, type: "cause_effect", schemaVersion: "cause-effect-v1", direction: entry.card.direction, cause: entry.card.cause, effect: entry.card.effect, comparisonMode: null, subjectA: null, subjectB: null, comparisonAxes: [], expectedSimilarities: [], expectedDifferences: [] });
  }
  if (entry.card.kind === "compare_contrast") {
    return learningObjectCandidateSchema.parse({ ...base, type: "compare_contrast", schemaVersion: "compare-contrast-v1", direction: null, cause: null, effect: null, comparisonMode: entry.card.comparisonMode, subjectA: entry.card.subjectA, subjectB: entry.card.subjectB, comparisonAxes: entry.card.comparisonAxes, expectedSimilarities: entry.card.expectedSimilarities, expectedDifferences: entry.card.expectedDifferences });
  }
  return learningObjectCandidateSchema.parse({ ...base, type: entry.card.kind, schemaVersion: "learning-object-v1", direction: null, cause: null, effect: null, comparisonMode: null, subjectA: null, subjectB: null, comparisonAxes: [], expectedSimilarities: [], expectedDifferences: [] });
}

function summarize(cases: BenchmarkCaseResult[]): MedicalBenchmarkReport {
  const total = cases.length;
  const passed = cases.filter((entry) => entry.passed).length;
  const breakdown: MedicalBenchmarkReport["questionTypeBreakdown"] = {
    atomic_qa: { total: 0, passed: 0, failed: 0 }, cloze: { total: 0, passed: 0, failed: 0 },
    cause_effect: { total: 0, passed: 0, failed: 0 }, compare_contrast: { total: 0, passed: 0, failed: 0 },
  };
  const failureCodes: Record<string, number> = {};
  for (const result of cases) {
    const bucket = breakdown[result.selectedQuestionType];
    bucket.total += 1;
    if (result.passed) bucket.passed += 1;
    else bucket.failed += 1;
    for (const code of result.failureCodes) failureCodes[code] = (failureCodes[code] ?? 0) + 1;
  }
  const round = (value: number) => Number(value.toFixed(4));
  return {
    version: MEDICAL_GENERATION_BENCHMARK_VERSION,
    total,
    passed,
    failed: total - passed,
    passRate: round(passed / total),
    routeAccuracy: round(cases.filter((result, index) => result.selectedQuestionType === medicalGenerationBenchmarkCases[index]?.expectedQuestionType).length / total),
    fallbackAccuracy: round(cases.filter((result, index) => result.usedFallback === medicalGenerationBenchmarkCases[index]?.expectedFallback).length / total),
    schemaValidityRate: round(cases.filter((result) => result.schemaValid).length / total),
    groundingPassRate: round(cases.filter((result, index) => result.groundingStatus === medicalGenerationBenchmarkCases[index]?.expectedGroundingStatus).length / total),
    failureCodes: Object.fromEntries(Object.entries(failureCodes).sort(([left], [right]) => left.localeCompare(right))),
    questionTypeBreakdown: breakdown,
    cases,
  };
}
