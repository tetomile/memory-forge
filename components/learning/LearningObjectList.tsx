"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  LoaderCircle,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { SetupNotice } from "@/components/ui/SetupNotice";
import { LearningObjectFeedback } from "@/components/learning/LearningObjectFeedback";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
  learningObjectValidationStatusSchema,
  regenerationScopeSchema,
} from "@/features/learning/schema";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import {
  groundingQualityFlagLabel,
  groundingQualityFlagSchema,
  groundingStatusLabel,
  groundingStatusSchema,
} from "@/features/grounding/quality";
import {
  actOnLearningObjects,
  regenerateLearningObject,
} from "@/lib/supabase/learning-client";
import { createClient } from "@/lib/supabase/client";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import { comparisonAxisSchema, comparisonDifferenceSchema, comparisonModeSchema, comparisonSimilaritySchema } from "@/features/compare-contrast/schema";

const PAGE_SIZE = 20;
const GROUNDING_FILTERS = ["grounded", "weak_evidence", "ambiguous_answer", "page_mismatch", "missing_source", "duplicate_candidate", "answer_leak", "needs_human_review"] as const;
const FEEDBACK_FILTERS = ["wrong", "duplicate", "ambiguous"] as const;

const objectRowSchema = z.object({
  id: z.uuid(),
  knowledge_item_id: z.uuid(),
  type: learningObjectTypeSchema,
  cause_effect_direction: causeEffectDirectionSchema.nullable(),
  cause: z.string().nullable(),
  effect: z.string().nullable(),
  comparison_mode: comparisonModeSchema.nullable(),
  subject_a: z.string().nullable(),
  subject_b: z.string().nullable(),
  comparison_axes: z.array(comparisonAxisSchema),
  expected_similarities: z.array(comparisonSimilaritySchema),
  expected_differences: z.array(comparisonDifferenceSchema),
  prompt: z.string(),
  answer: z.string(),
  accepted_answers: z.array(z.string()),
  explanation: z.string(),
  hint: z.string().nullable(),
  misconception: z.string().nullable(),
  importance: knowledgeImportanceSchema,
  estimated_difficulty: z.number(),
  ai_confidence: z.number(),
  validation_status: learningObjectValidationStatusSchema,
  validation_issues: z.array(z.string()),
  source_document_id: z.uuid(),
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  grounding_status: groundingStatusSchema,
  grounding_flags: z.array(groundingQualityFlagSchema),
  grounding_checked_at: z.string().nullable(),
  status: learningObjectStatusSchema,
  user_edited: z.boolean(),
  is_regeneration_candidate: z.boolean(),
  created_at: z.string(),
  knowledge_item: z.object({
    title: z.string(),
    hierarchy_path: z.array(z.string()),
    course_id: z.uuid(),
    course: z.object({ title: z.string() }),
  }),
  source_document: z.object({ filename: z.string() }),
});

const optionCourseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  documents: z.array(z.object({ id: z.uuid(), filename: z.string() })),
  knowledge_items: z.array(z.object({ id: z.uuid(), title: z.string(), hierarchy_path: z.array(z.string()) })),
});

const candidateLinkSchema = z.object({
  object_a_id: z.uuid(),
  object_b_id: z.uuid(),
  similarity_score: z.number(),
  rationale: z.string(),
});
const feedbackObjectSchema = z.object({ learning_object_id: z.uuid() });

type ObjectRow = z.infer<typeof objectRowSchema>;
type CourseOption = z.infer<typeof optionCourseSchema>;
type CandidateLink = z.infer<typeof candidateLinkSchema>;

const OBJECT_SELECT: string = `
  id, knowledge_item_id, type, cause_effect_direction, cause, effect, comparison_mode, subject_a, subject_b,
  comparison_axes, expected_similarities, expected_differences, prompt, answer, accepted_answers, explanation,
  hint, misconception, importance, estimated_difficulty, ai_confidence,
  validation_status, validation_issues, source_document_id, source_page_start,
  source_page_end, source_excerpt, grounding_status, grounding_flags,
  grounding_checked_at, status, user_edited,
  is_regeneration_candidate, created_at,
  knowledge_item:knowledge_items!inner(
    title, hierarchy_path, course_id,
    course:courses!knowledge_items_course_id_fkey(title)
  ),
  source_document:documents!learning_objects_source_document_id_fkey(filename)
`;

export function LearningObjectList() {
  const supabase = createClient();
  const [objects, setObjects] = useState<ObjectRow[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [candidateLinks, setCandidateLinks] = useState<CandidateLink[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [typeFilter, setTypeFilter] = useState("all");
  const [importanceFilter, setImportanceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [validationFilter, setValidationFilter] = useState("all");
  const [courseFilter, setCourseFilter] = useState("all");
  const [documentFilter, setDocumentFilter] = useState("all");
  const [chapterFilter, setChapterFilter] = useState("all");
  const [knowledgeFilter, setKnowledgeFilter] = useState("all");
  const [groundingFilter, setGroundingFilter] = useState("all");
  const [feedbackFilter, setFeedbackFilter] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      const courseId = query.get("courseId");
      const chapter = query.get("chapter");
      const status = query.get("status");
      const grounding = query.get("grounding");
      const feedback = query.get("feedback");
      if (courseId) setCourseFilter(courseId);
      if (chapter) setChapterFilter(chapter);
      if (status && ["draft", "needs_review", "approved", "hidden"].includes(status)) setStatusFilter(status);
      if (grounding && (GROUNDING_FILTERS as readonly string[]).includes(grounding)) setGroundingFilter(grounding);
      if (feedback && (FEEDBACK_FILTERS as readonly string[]).includes(feedback)) setFeedbackFilter(feedback);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const loadOptions = useCallback(async () => {
    if (!supabase) return;
    const { data, error: optionError } = await supabase
      .from("courses")
      .select("id, title, documents(id, filename), knowledge_items(id, title, hierarchy_path)")
      .order("created_at", { ascending: false });
    if (optionError) throw new Error(`絞り込み候補を取得できませんでした: ${optionError.message}`);
    const parsed = z.array(optionCourseSchema).safeParse(data as unknown);
    if (!parsed.success) throw new Error("絞り込み候補の形式が不正です");
    setCourses(parsed.data);
  }, [supabase]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      let feedbackObjectIds: string[] | null = null;
      if (feedbackFilter !== "all") {
        const { data: feedbackData, error: feedbackError } = await supabase
          .from("learning_object_feedback")
          .select("learning_object_id")
          .eq("feedback_type", feedbackFilter);
        if (feedbackError) throw new Error(`品質フィードバックを読み込めませんでした: ${feedbackError.message}`);
        const parsedFeedback = z.array(feedbackObjectSchema).safeParse(feedbackData as unknown);
        if (!parsedFeedback.success) throw new Error("品質フィードバックの形式が不正です");
        feedbackObjectIds = parsedFeedback.data.map((item) => item.learning_object_id);
      }
      let query = supabase
        .from("learning_objects")
        .select(OBJECT_SELECT, { count: "exact" })
        .neq("status", "deleted")
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (typeFilter !== "all") query = query.eq("type", typeFilter);
      if (importanceFilter !== "all") query = query.eq("importance", importanceFilter);
      if (statusFilter !== "all") query = query.eq("status", statusFilter);
      if (validationFilter !== "all") query = query.eq("validation_status", validationFilter);
      if (groundingFilter !== "all") query = query.eq("grounding_status", groundingFilter);
      if (feedbackObjectIds !== null) {
        if (feedbackObjectIds.length === 0) {
          setObjects([]);
          setTotal(0);
          setCandidateLinks([]);
          setError(null);
          return;
        }
        query = query.in("id", feedbackObjectIds);
      }
      if (courseFilter !== "all") query = query.eq("knowledge_item.course_id", courseFilter);
      if (documentFilter !== "all") query = query.eq("source_document_id", documentFilter);
      if (knowledgeFilter !== "all") query = query.eq("knowledge_item_id", knowledgeFilter);
      const safeSearch = search.trim().replace(/[%_,()]/g, " ");
      if (safeSearch) query = query.or(`prompt.ilike.%${safeSearch}%,answer.ilike.%${safeSearch}%`);
      const { data, error: listError, count } = await query;
      if (listError) throw new Error(`問題を読み込めませんでした: ${listError.message}`);
      const parsed = z.array(objectRowSchema).safeParse(data as unknown);
      if (!parsed.success) throw new Error("問題データの形式が不正です。Phase 4マイグレーションを確認してください");
      const chapterFiltered = chapterFilter === "all"
        ? parsed.data
        : parsed.data.filter((object) => object.knowledge_item.hierarchy_path.includes(chapterFilter));
      setObjects(chapterFiltered);
      setTotal(count ?? 0);
      setSelected(new Set());

      const ids = parsed.data.map((object) => object.id);
      if (ids.length === 0) {
        setCandidateLinks([]);
      } else {
        const expression = `object_a_id.in.(${ids.join(",")}),object_b_id.in.(${ids.join(",")})`;
        const { data: linkData, error: linkError } = await supabase
          .from("learning_object_candidate_links")
          .select("object_a_id, object_b_id, similarity_score, rationale")
          .eq("review_status", "pending")
          .or(expression);
        if (linkError) throw new Error(`重複候補を読み込めませんでした: ${linkError.message}`);
        const links = z.array(candidateLinkSchema).safeParse(linkData as unknown);
        if (!links.success) throw new Error("重複候補の形式が不正です");
        setCandidateLinks(links.data);
      }
      setError(null);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : "問題を読み込めませんでした");
    } finally {
      setLoading(false);
    }
  }, [chapterFilter, courseFilter, documentFilter, feedbackFilter, groundingFilter, importanceFilter, knowledgeFilter, page, search, statusFilter, supabase, typeFilter, validationFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadOptions().catch((optionError: unknown) => {
      setError(optionError instanceof Error ? optionError.message : "絞り込み候補を読み込めませんでした");
    }), 0);
    return () => window.clearTimeout(timer);
  }, [loadOptions]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedCourse = courses.find((course) => course.id === courseFilter);
  const documents = courseFilter === "all" ? courses.flatMap((course) => course.documents) : selectedCourse?.documents ?? [];
  const knowledgeItems = courseFilter === "all" ? courses.flatMap((course) => course.knowledge_items) : selectedCourse?.knowledge_items ?? [];
  const chapters = [...new Set(knowledgeItems.flatMap((item) => item.hierarchy_path.slice(0, 1)))].filter(Boolean);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function resetPage() {
    setPage(0);
  }

  async function act(action: "approve" | "hide" | "delete", ids = [...selected]) {
    if (ids.length === 0) return;
    if (action === "delete" && !window.confirm(`${ids.length}件の問題を削除しますか？`)) return;
    setBusy(true);
    try {
      await actOnLearningObjects(ids, action);
      await load();
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : "問題操作に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(objectId: string, scope: z.infer<typeof regenerationScopeSchema>) {
    setBusy(true);
    try {
      await regenerateLearningObject({ target: "object", objectId, scope });
      await load();
    } catch (regenerationError: unknown) {
      setError(regenerationError instanceof Error ? regenerationError.message : "再生成に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) return <SetupNotice />;

  return (
    <div className="space-y-5">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">{error}</div>}
      <section className="panel p-5 sm:p-6" aria-label="問題の絞り込み">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Filter label="形式" value={typeFilter} onChange={(value) => { setTypeFilter(value); resetPage(); }} options={[{ value: "atomic_qa", label: "Atomic Q&A" }, { value: "cloze", label: "Cloze" }, { value: "cause_effect", label: "Cause/Effect" }, { value: "compare_contrast", label: "Compare/Contrast" }]} />
          <Filter label="重要度" value={importanceFilter} onChange={(value) => { setImportanceFilter(value); resetPage(); }} options={["essential", "important", "standard", "advanced", "excluded"].map((value) => ({ value, label: value }))} />
          <Filter label="状態" value={statusFilter} onChange={(value) => { setStatusFilter(value); resetPage(); }} options={["draft", "needs_review", "approved", "hidden"].map((value) => ({ value, label: statusLabel(value) }))} />
          <Filter label="検証" value={validationFilter} onChange={(value) => { setValidationFilter(value); resetPage(); }} options={["pending", "valid", "needs_review", "rejected"].map((value) => ({ value, label: validationLabel(value) }))} />
          <Filter label="根拠" value={groundingFilter} onChange={(value) => { setGroundingFilter(value); resetPage(); }} options={GROUNDING_FILTERS.map((value) => ({ value, label: groundingStatusLabel(value) }))} />
          <Filter label="報告" value={feedbackFilter} onChange={(value) => { setFeedbackFilter(value); resetPage(); }} options={FEEDBACK_FILTERS.map((value) => ({ value, label: value === "wrong" ? "内容に誤り" : value === "duplicate" ? "重複" : "曖昧" }))} />
          <Filter label="教材" value={courseFilter} onChange={(value) => { setCourseFilter(value); setDocumentFilter("all"); setKnowledgeFilter("all"); resetPage(); }} options={courses.map((course) => ({ value: course.id, label: course.title }))} />
          <Filter label="PDF" value={documentFilter} onChange={(value) => { setDocumentFilter(value); resetPage(); }} options={documents.map((document) => ({ value: document.id, label: document.filename }))} />
          <Filter label="章" value={chapterFilter} onChange={(value) => { setChapterFilter(value); resetPage(); }} options={chapters.map((chapter) => ({ value: chapter, label: chapter }))} />
          <Filter label="Knowledge Item" value={knowledgeFilter} onChange={(value) => { setKnowledgeFilter(value); resetPage(); }} options={knowledgeItems.map((item) => ({ value: item.id, label: item.title }))} />
        </div>
        <label className="relative mt-3 block">
          <span className="sr-only">問題を検索</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 text-[var(--faint)]" size={16} />
          <input className="form-input pl-10" value={search} onChange={(event) => { setSearch(event.target.value); resetPage(); }} placeholder="問題文または答えを検索" type="search" />
        </label>
      </section>

      <section className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={objects.length > 0 && selected.size === objects.length} onChange={(event) => setSelected(event.target.checked ? new Set(objects.map((object) => object.id)) : new Set())} />このページを選択</label>
          <span className="text-xs text-[var(--muted)]">{selected.size}件選択 · 全{total}件</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy || selected.size === 0} onClick={() => void act("approve")}><Check size={14} />承認</button>
          <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy || selected.size === 0} onClick={() => void act("hide")}><EyeOff size={14} />非公開</button>
          <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy || selected.size === 0} onClick={() => void act("delete")}><Trash2 size={14} />削除</button>
        </div>
      </section>

      {loading ? (
        <div className="panel grid min-h-72 place-items-center"><span className="flex items-center gap-2 text-sm text-[var(--muted)]"><LoaderCircle className="animate-spin" size={18} />問題を読み込んでいます</span></div>
      ) : objects.length === 0 ? (
        <div className="panel empty-state p-8"><div><Sparkles className="mx-auto text-[var(--accent-deep)]" size={28} /><p className="mt-4 font-semibold">条件に一致する問題はありません</p><p className="mt-2 text-xs text-[var(--muted)]">確認済みKnowledge Itemから問題を生成してください。</p></div></div>
      ) : (
        <div className="space-y-3">
          {objects.map((object) => {
            const duplicate = candidateLinks.find((link) => link.object_a_id === object.id || link.object_b_id === object.id);
            const needsReview = object.status === "needs_review" || object.validation_status !== "valid" || object.grounding_status !== "grounded";
            return (
              <article className={`panel p-5 sm:p-6 ${needsReview ? "border-amber-300" : ""} ${object.status === "hidden" ? "opacity-65" : ""}`} key={object.id}>
                <div className="flex items-start gap-3">
                  <input className="mt-1" type="checkbox" aria-label={`${object.prompt}を選択`} checked={selected.has(object.id)} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(object.id); else next.delete(object.id); return next; })} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--paper-deep)] px-2.5 py-1 text-[10px] font-semibold">{object.type === "atomic_qa" ? "Atomic Q&A" : object.type === "cloze" ? "Cloze" : object.type === "cause_effect" ? "Cause/Effect" : "Compare/Contrast"}</span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${needsReview ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}`}>{statusLabel(object.status)} · {validationLabel(object.validation_status)}</span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${object.grounding_status === "grounded" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{groundingStatusLabel(object.grounding_status)}</span>
                      {object.is_regeneration_candidate && <span className="rounded-full bg-blue-100 px-2.5 py-1 text-[10px] font-semibold text-blue-800">再生成候補</span>}
                      {object.user_edited && <span className="text-[10px] text-[var(--accent-deep)]">編集済み</span>}
                    </div>
                    <p className="mt-3 text-base font-semibold leading-7">{renderPrompt(object.prompt)}</p>
                    <p className="mt-2 text-sm leading-6"><span className="font-semibold text-[var(--accent-deep)]">答え:</span> {object.answer}</p>
                    {object.type === "cause_effect" && <p className="mt-2 text-xs leading-5 text-[var(--muted)]">{object.cause_effect_direction === "cause_to_effect" ? "原因 → 結果" : "結果 → 原因"}: {object.cause} → {object.effect}</p>}
                    {object.type === "compare_contrast" && <div className="mt-2 space-y-1 text-xs leading-5 text-[var(--muted)]"><p>{object.subject_a} / {object.subject_b} · {object.comparison_mode}</p><p>比較軸: {object.comparison_axes.join(" / ")}</p></div>}
                    <p className="mt-2 text-[11px] text-[var(--muted)]">{object.knowledge_item.course.title} · {object.knowledge_item.title} · {object.source_document.filename} p.{pageLabel(object)} · confidence {Math.round(object.ai_confidence * 100)}%</p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">最終根拠検証: {object.grounding_checked_at ? new Date(object.grounding_checked_at).toLocaleString("ja-JP") : "未検証"}{object.grounding_flags.length > 0 ? ` · ${object.grounding_flags.map(groundingQualityFlagLabel).join(" / ")}` : ""}</p>
                    {needsReview && object.validation_issues.length > 0 && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-900"><AlertTriangle className="mr-2 inline" size={13} />{object.validation_issues.join(" / ")}</div>}
                    {duplicate && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">重複候補 {Math.round(duplicate.similarity_score * 100)}% — {duplicate.rationale}</div>}
                    <details className="mt-3 rounded-xl border border-[var(--line)] bg-white/50 p-3">
                      <summary className="cursor-pointer text-xs font-semibold">解説と元PDF根拠を表示</summary>
                      <p className="mt-3 text-sm leading-6">{object.explanation}</p>
                      <blockquote className="mt-3 border-l-2 border-[var(--accent)] pl-3 text-xs leading-6 text-[var(--muted)]">{object.source_excerpt}</blockquote>
                    </details>
                    <div className="mt-3">
                      <LearningObjectFeedback compact objectId={object.id} sourceContext="question_list" />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    <Link className="button-secondary min-h-9 px-3 py-1 text-xs" href={`/questions/${object.id}`}>詳細・編集</Link>
                    <details className="relative">
                      <summary className="button-secondary min-h-9 cursor-pointer list-none px-3 py-1 text-xs"><RotateCcw size={14} />再生成</summary>
                      <div className="absolute right-0 z-10 mt-1 w-44 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-2 shadow-xl">
                        {regenerationOptions.map((option) => <button className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--paper)]" disabled={busy} key={option.value} type="button" onClick={() => void regenerate(object.id, option.value)}>{option.label}</button>)}
                      </div>
                    </details>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <nav className="flex items-center justify-center gap-3" aria-label="問題一覧ページ">
        <button className="icon-button" type="button" aria-label="前のページ" disabled={page === 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}><ChevronLeft size={17} /></button>
        <span className="text-xs tabular-nums text-[var(--muted)]">{page + 1} / {totalPages}</span>
        <button className="icon-button" type="button" aria-label="次のページ" disabled={page + 1 >= totalPages || loading} onClick={() => setPage((value) => value + 1)}><ChevronRight size={17} /></button>
      </nav>
    </div>
  );
}

const regenerationOptions: readonly { value: Exclude<z.infer<typeof regenerationScopeSchema>, "knowledge_item">; label: string }[] = [
  { value: "full", label: "問題全体を再生成" },
  { value: "force_atomic_qa", label: "Atomic Q&Aとして" },
  { value: "force_cloze", label: "Clozeとして" },
  { value: "force_cause_effect", label: "Cause/Effectとして" },
  { value: "force_compare_contrast", label: "Compare/Contrastとして" },
  { value: "prompt_only", label: "問題文だけ改善" },
  { value: "explanation_only", label: "解説だけ改善" },
];

function Filter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[] }) {
  return <label className="space-y-1.5"><span className="form-label">{label}</span><select className="form-input" value={value} onChange={(event) => onChange(event.target.value)}><option value="all">すべて</option>{options.map((option) => <option key={`${label}-${option.value}`} value={option.value}>{option.label}</option>)}</select></label>;
}

function statusLabel(value: string): string {
  return { draft: "下書き", needs_review: "要確認", approved: "承認済み", hidden: "非公開", deleted: "削除済み" }[value] ?? value;
}

function validationLabel(value: string): string {
  return { pending: "未検証", valid: "検証済み", needs_review: "要確認", rejected: "不合格" }[value] ?? value;
}

function pageLabel(object: Pick<ObjectRow, "source_page_start" | "source_page_end">): string {
  return object.source_page_start === object.source_page_end ? String(object.source_page_start) : `${object.source_page_start}–${object.source_page_end}`;
}

function renderPrompt(prompt: string): string {
  return prompt.replace("{{blank}}", "［　　　　　］");
}
