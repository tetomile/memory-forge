import { z } from "zod";
import {
  MEDICAL_TAXONOMY_VERSION,
  clinicalTaskCodeSchema,
  disciplineCodeSchema,
  examRelevanceCodeSchema,
  knowledgeKindCodeSchema,
  organSystemCodeSchema,
} from "@/features/medical-taxonomy/definitions";

export const SAMPLE_COURSE_VERSION = 1;
export const SAMPLE_COURSE_FILENAME = "circulatory-physiology-demo-v1.pdf";
export const SAMPLE_COURSE_PUBLIC_TEMPLATE_PATH = "/sample-course/circulatory-physiology-demo-v1.pdf";
export const SAMPLE_COURSE_PDF_SHA256 = "6f1cda6bff9cf81de115bd2e3743d41ecbd79754532827420b32f1ede5d60b98";
export const SAMPLE_COURSE_PDF_SIZE = 347_963;

const pageSchema = z.object({ page: z.number().int().positive(), headingPath: z.array(z.string().min(1)).min(1), content: z.string().min(40) });
const itemSchema = z.object({
  key: z.string().regex(/^sample-v1-[0-9]{2}$/),
  type: z.enum(["atomic_qa", "cloze"]),
  title: z.string().min(1),
  category: z.enum(["definition", "cause", "mechanism", "feature", "comparison", "number", "sequence", "application", "other"]),
  importance: z.enum(["essential", "important", "standard", "advanced", "excluded"]),
  page: z.number().int().positive(),
  sourceExcerpt: z.string().min(1),
  prompt: z.string().min(1),
  answer: z.string().min(1),
  explanation: z.string().min(1),
  taxonomy: z.object({
    knowledgeKind: knowledgeKindCodeSchema,
    clinicalTask: clinicalTaskCodeSchema,
  }),
});

export const sampleCourseTemplateSchema = z.object({
  version: z.literal(SAMPLE_COURSE_VERSION),
  title: z.string().min(1),
  rightsNotice: z.string().min(1),
  taxonomy: z.object({
    version: z.literal(MEDICAL_TAXONOMY_VERSION),
    discipline: disciplineCodeSchema,
    primaryOrganSystem: organSystemCodeSchema,
    examRelevance: examRelevanceCodeSchema,
  }),
  pages: z.array(pageSchema).length(3),
  items: z.array(itemSchema).min(12).max(20),
}).superRefine((template, context) => {
  const prompts = new Set<string>();
  for (const item of template.items) {
    const page = template.pages.find((candidate) => candidate.page === item.page);
    if (!page?.content.includes(item.sourceExcerpt) || !hasLexicalSupport(page.content, item.answer)) {
      context.addIssue({ code: "custom", path: ["items", item.key], message: "根拠文章と回答は対応するページに含まれる必要があります" });
    }
    if (normalize(item.prompt.replace("{{blank}}", "")).includes(normalize(item.answer))) {
      context.addIssue({ code: "custom", path: ["items", item.key, "prompt"], message: "問題文に答えを含められません" });
    }
    const normalizedPrompt = normalize(item.prompt);
    if (prompts.has(normalizedPrompt)) context.addIssue({ code: "custom", path: ["items", item.key], message: "重複した問題は作成できません" });
    prompts.add(normalizedPrompt);
    if (item.type === "cloze" && item.prompt.split("{{blank}}").length !== 2) {
      context.addIssue({ code: "custom", path: ["items", item.key, "prompt"], message: "Clozeは空欄を1つだけ持つ必要があります" });
    }
  }
});

export const sampleCourseTemplate = sampleCourseTemplateSchema.parse({
  version: SAMPLE_COURSE_VERSION,
  title: "循環生理の基礎（準備済みデモ）",
  rightsNotice: "Memory Forgeが新規作成した教育用デモです。診断、処方、治療判断には使用しません。",
  taxonomy: {
    version: MEDICAL_TAXONOMY_VERSION,
    discipline: "physiology",
    primaryOrganSystem: "cardiovascular",
    examRelevance: "cbt",
  },
  pages: [
    { page: 1, headingPath: ["循環生理の基礎", "心周期と拍出量"], content: "心周期は、心臓が一回の拍動で収縮期と拡張期を順に行う過程である。収縮期には心室が収縮し、拡張期には心室が弛緩して血液を受け入れる。一回拍出量は、一回の心拍で一つの心室から拍出される血液量である。心拍出量 ＝ 心拍数 × 一回拍出量。心拍出量は、心臓が一分間に拍出する血液量を表す基本的な関係である。" },
    { page: 2, headingPath: ["循環生理の基礎", "前負荷と後負荷"], content: "前負荷は、心室が収縮を始める直前に受ける伸展の程度を表す。前負荷は、拡張期に心室へ戻る血液量と関連する。後負荷は、心室が血液を拍出するときに対抗する負荷を表す。後負荷が大きいほど、心室は血液を拍出するためにより大きな力を必要とする。前負荷は収縮前の心室の伸展に関係する。後負荷は拍出時に対抗する負荷に関係する。前負荷と後負荷は、いずれも一回拍出量に関係するが、同じ概念ではない。" },
    { page: 3, headingPath: ["循環生理の基礎", "関係を整理する"], content: "前負荷が増えると、一定の範囲では心筋線維の伸展が増え、一回拍出量が増える方向に働く。この関係はフランク・スターリングの関係として知られる。後負荷が増えると、他の条件が同じなら、一回拍出量は減少する方向に働く。心拍数が変化しても、一回拍出量は別の要因で変化しうる。そのため、心拍出量を考えるときは心拍数と一回拍出量を分けて確認する。心周期は収縮期と拡張期からなる。心拍出量は心拍数と一回拍出量の積である。前負荷と後負荷は、一回拍出量に異なる方向から関係する。" },
  ],
  items: [
    { key: "sample-v1-01", type: "atomic_qa", title: "心周期", category: "definition", importance: "important", page: 1, sourceExcerpt: "心周期は、心臓が一回の拍動で収縮期と拡張期を順に行う過程である。", prompt: "心臓が一回の拍動で収縮期と拡張期を順に行う過程を何といいますか。", answer: "心周期", explanation: "心周期は一回の拍動に含まれる過程の名称です。", taxonomy: { knowledgeKind: "definition", clinicalTask: "recall_fact" } },
    { key: "sample-v1-02", type: "atomic_qa", title: "収縮期", category: "feature", importance: "standard", page: 1, sourceExcerpt: "収縮期には心室が収縮し、拡張期には心室が弛緩して血液を受け入れる。", prompt: "収縮期に心室では何が起こりますか。", answer: "心室が収縮する", explanation: "収縮期は心室が収縮する時期です。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "recall_fact" } },
    { key: "sample-v1-03", type: "atomic_qa", title: "拡張期", category: "feature", importance: "standard", page: 1, sourceExcerpt: "収縮期には心室が収縮し、拡張期には心室が弛緩して血液を受け入れる。", prompt: "拡張期に心室はどのように血液を受け入れますか。", answer: "弛緩して血液を受け入れる", explanation: "拡張期には心室が弛緩します。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "recall_fact" } },
    { key: "sample-v1-04", type: "atomic_qa", title: "一回拍出量", category: "definition", importance: "important", page: 1, sourceExcerpt: "一回拍出量は、一回の心拍で一つの心室から拍出される血液量である。", prompt: "一回の心拍で一つの心室から拍出される血液量を何といいますか。", answer: "一回拍出量", explanation: "一回拍出量は一拍ごとの拍出量です。", taxonomy: { knowledgeKind: "definition", clinicalTask: "recall_fact" } },
    { key: "sample-v1-05", type: "cloze", title: "心拍出量の式", category: "number", importance: "essential", page: 1, sourceExcerpt: "心拍出量 ＝ 心拍数 × 一回拍出量。", prompt: "心拍出量 ＝ {{blank}}", answer: "心拍数 × 一回拍出量", explanation: "心拍出量は心拍数と一回拍出量の積です。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "recall_fact" } },
    { key: "sample-v1-06", type: "atomic_qa", title: "心拍出量", category: "definition", importance: "important", page: 1, sourceExcerpt: "心拍出量は、心臓が一分間に拍出する血液量を表す基本的な関係である。", prompt: "心臓が一分間に拍出する血液量を表す量は何ですか。", answer: "心拍出量", explanation: "心拍出量は一分間あたりの拍出量です。", taxonomy: { knowledgeKind: "definition", clinicalTask: "recall_fact" } },
    { key: "sample-v1-07", type: "atomic_qa", title: "前負荷", category: "definition", importance: "important", page: 2, sourceExcerpt: "前負荷は、心室が収縮を始める直前に受ける伸展の程度を表す。", prompt: "心室が収縮を始める直前に受ける伸展の程度を何といいますか。", answer: "前負荷", explanation: "前負荷は収縮直前の伸展に関係します。", taxonomy: { knowledgeKind: "definition", clinicalTask: "recall_fact" } },
    { key: "sample-v1-08", type: "atomic_qa", title: "前負荷と還流", category: "cause", importance: "standard", page: 2, sourceExcerpt: "前負荷は、拡張期に心室へ戻る血液量と関連する。", prompt: "前負荷は、どの時期に心室へ戻る血液量と関連しますか。", answer: "拡張期", explanation: "前負荷は拡張期の還流と関連します。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "explain_mechanism" } },
    { key: "sample-v1-09", type: "atomic_qa", title: "後負荷", category: "definition", importance: "important", page: 2, sourceExcerpt: "後負荷は、心室が血液を拍出するときに対抗する負荷を表す。", prompt: "心室が血液を拍出するときに対抗する負荷を何といいますか。", answer: "後負荷", explanation: "後負荷は拍出時に対抗する負荷です。", taxonomy: { knowledgeKind: "definition", clinicalTask: "recall_fact" } },
    { key: "sample-v1-10", type: "atomic_qa", title: "後負荷の増加", category: "mechanism", importance: "standard", page: 2, sourceExcerpt: "後負荷が大きいほど、心室は血液を拍出するためにより大きな力を必要とする。", prompt: "後負荷が大きいとき、心室が拍出に必要とする力はどうなりますか。", answer: "より大きな力を必要とする", explanation: "後負荷の増加は拍出に必要な力を増やします。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "explain_mechanism" } },
    { key: "sample-v1-11", type: "atomic_qa", title: "フランク・スターリングの関係", category: "mechanism", importance: "important", page: 3, sourceExcerpt: "前負荷が増えると、一定の範囲では心筋線維の伸展が増え、一回拍出量が増える方向に働く。この関係はフランク・スターリングの関係として知られる。", prompt: "一定の範囲で前負荷が増えると、一回拍出量はどの方向に働きますか。", answer: "増える方向に働く", explanation: "この基本関係はフランク・スターリングの関係です。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "explain_mechanism" } },
    { key: "sample-v1-12", type: "atomic_qa", title: "後負荷と一回拍出量", category: "mechanism", importance: "important", page: 3, sourceExcerpt: "後負荷が増えると、他の条件が同じなら、一回拍出量は減少する方向に働く。", prompt: "他の条件が同じで後負荷が増えると、一回拍出量はどの方向に働きますか。", answer: "減少する方向に働く", explanation: "後負荷の増加は一回拍出量を減らす方向に関係します。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "explain_mechanism" } },
    { key: "sample-v1-13", type: "atomic_qa", title: "心拍出量の考え方", category: "comparison", importance: "standard", page: 3, sourceExcerpt: "そのため、心拍出量を考えるときは心拍数と一回拍出量を分けて確認する。", prompt: "心拍出量を考えるとき、別々に確認する必要がある二つの要素は何ですか。", answer: "心拍数と一回拍出量", explanation: "二つの要素を分けて考えます。", taxonomy: { knowledgeKind: "physiology_relationship", clinicalTask: "interpret_data" } },
  ],
});

export function normalizeSampleText(value: string): string {
  return normalize(value);
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja-JP").replace(/[\s\p{P}\p{S}]/gu, "");
}

function hasLexicalSupport(evidence: string, candidate: string): boolean {
  const normalizedEvidence = normalize(evidence);
  const normalizedCandidate = normalize(candidate);
  if (normalizedEvidence.includes(normalizedCandidate)) return true;
  if (normalizedCandidate.length < 3) return false;
  const grams = new Set<string>();
  for (let index = 0; index < normalizedCandidate.length - 1; index += 1) grams.add(normalizedCandidate.slice(index, index + 2));
  const supported = [...grams].filter((gram) => normalizedEvidence.includes(gram)).length;
  return supported / grams.size >= 0.8;
}
