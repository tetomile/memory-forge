"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  EyeOff,
  FileText,
  LoaderCircle,
  Network,
  RefreshCw,
  Sparkles,
  BookMarked,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { SetupNotice } from "@/components/ui/SetupNotice";
import {
  MEDICAL_TAXONOMY_VERSION,
  medicalTaxonomyDimensionLabels,
} from "@/features/medical-taxonomy/definitions";
import { matchesMedicalTaxonomyFilter } from "@/features/medical-taxonomy/filter";
import {
  knowledgeItemTaxonomyAssignmentSchema,
  medicalTaxonomyFilterSchema,
  medicalTaxonomyTermSchema,
  type KnowledgeItemTaxonomyAssignment,
  type MedicalTaxonomyFilter,
  type MedicalTaxonomyTerm,
} from "@/features/medical-taxonomy/schema";
import { productEventIdempotencyKey } from "@/features/product-events/schema";
import {
  duplicateControlLabelJa,
  questionRouteReasonLabelsJa,
} from "@/features/question-router/router";
import type { QuestionRouteApiResult } from "@/features/question-router/schema";
import type { CauseEffectDirection } from "@/features/cause-effect/schema";
import type { ComparisonMode } from "@/features/compare-contrast/schema";
import { trackClientProductEventBestEffort } from "@/lib/product-events/client";
import {
  knowledgeCategorySchema,
  knowledgeHierarchyLevelSchema,
  knowledgeImportanceSchema,
  knowledgeStatusSchema,
} from "@/features/knowledge/schema";
import {
  processKnowledgeDocumentFully,
  updateKnowledgeItem,
} from "@/lib/supabase/knowledge-client";
import {
  previewQuestionRoute,
  processLearningObject,
} from "@/lib/supabase/learning-client";
import { createClient } from "@/lib/supabase/client";

const jobSchema = z.object({
  id: z.uuid(),
  job_type: z.string(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review", "cancelled"]),
  current_step: z.string(),
  progress: z.number().int().min(0).max(100),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const documentSchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  extraction_status: z.string(),
  ocr_status: z.string(),
  processing_jobs: z.array(jobSchema),
});

const itemSchema = z.object({
  id: z.uuid(),
  course_id: z.uuid(),
  parent_id: z.uuid().nullable(),
  hierarchy_level: knowledgeHierarchyLevelSchema,
  hierarchy_path: z.array(z.string()),
  title: z.string(),
  description: z.string(),
  category: knowledgeCategorySchema,
  importance: knowledgeImportanceSchema,
  estimated_difficulty: z.number(),
  ai_confidence: z.number(),
  source_document_id: z.uuid(),
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  source_chunk_ids: z.array(z.uuid()),
  status: knowledgeStatusSchema,
  user_confirmed: z.boolean(),
  user_edited: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  source_document: z.object({ filename: z.string() }),
});

const courseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  subject: z.string(),
  documents: z.array(documentSchema),
  knowledge_items: z.array(itemSchema),
});

const candidateSchema = z.object({
  id: z.uuid(),
  course_id: z.uuid(),
  item_a_id: z.uuid(),
  item_b_id: z.uuid(),
  kind: z.enum(["duplicate", "contradiction"]),
  similarity_score: z.number(),
  rationale: z.string(),
  review_status: z.enum(["pending", "confirmed", "rejected"]),
});

const taxonomyResponseSchema = z.object({
  taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION),
  terms: z.array(medicalTaxonomyTermSchema),
  assignments: z.array(knowledgeItemTaxonomyAssignmentSchema),
  summary: z.unknown().nullable(),
});

type CourseRow = z.infer<typeof courseSchema>;
type KnowledgeItemRow = z.infer<typeof itemSchema>;
type CandidateRow = z.infer<typeof candidateSchema>;

const COURSE_KNOWLEDGE_SELECT: string = `
  id, title, subject,
  documents (
    id, filename, extraction_status, ocr_status,
    processing_jobs (
      id, job_type, status, current_step, progress, attempt_count, error_message
    )
  ),
  knowledge_items (
    id, course_id, parent_id, hierarchy_level, hierarchy_path,
    title, description, category, importance, estimated_difficulty,
    ai_confidence, source_document_id, source_page_start, source_page_end,
    source_excerpt, source_chunk_ids, status, user_confirmed, user_edited,
    created_at, updated_at,
    source_document:documents!knowledge_items_source_document_id_fkey(filename)
  )
`;

export function KnowledgeList() {
  const supabase = createClient();
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [courseFilter, setCourseFilter] = useState("all");
  const [chapterFilter, setChapterFilter] = useState("all");
  const [themeFilter, setThemeFilter] = useState("all");
  const [taxonomyTerms, setTaxonomyTerms] = useState<MedicalTaxonomyTerm[]>([]);
  const [taxonomyAssignments, setTaxonomyAssignments] = useState<KnowledgeItemTaxonomyAssignment[]>([]);
  const [taxonomyFilter, setTaxonomyFilter] = useState<MedicalTaxonomyFilter>(() => medicalTaxonomyFilterSchema.parse({}));
  const [routePreviews, setRoutePreviews] = useState<Record<string, QuestionRouteApiResult>>({});
  const [causeEffectDirections, setCauseEffectDirections] = useState<Record<string, CauseEffectDirection>>({});
  const [comparisonModes, setComparisonModes] = useState<Record<string, ComparisonMode>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      const courseId = query.get("courseId");
      const chapter = query.get("chapter");
      if (courseId) setCourseFilter(courseId);
      if (chapter) setChapterFilter(chapter);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [courseResult, candidateResult, taxonomyResult] = await Promise.all([
      supabase
        .from("courses")
        .select(COURSE_KNOWLEDGE_SELECT)
        .order("created_at", { ascending: false }),
      supabase
        .from("knowledge_item_candidate_links")
        .select("id, course_id, item_a_id, item_b_id, kind, similarity_score, rationale, review_status")
        .eq("review_status", "pending"),
      fetch("/api/medical-taxonomy").then(async (response) => {
        if (!response.ok) throw new Error("医学分類を読み込めませんでした");
        return response.json() as Promise<unknown>;
      }),
    ]);
    if (courseResult.error) {
      setError(`Knowledge Itemを読み込めませんでした: ${courseResult.error.message}`);
      setLoading(false);
      return;
    }
    if (candidateResult.error) {
      setError(`重複・矛盾候補を読み込めませんでした: ${candidateResult.error.message}`);
      setLoading(false);
      return;
    }
    const parsedCourses = z.array(courseSchema).safeParse(courseResult.data as unknown);
    const parsedCandidates = z.array(candidateSchema).safeParse(candidateResult.data as unknown);
    const parsedTaxonomy = taxonomyResponseSchema.safeParse(taxonomyResult);
    if (!parsedCourses.success || !parsedCandidates.success || !parsedTaxonomy.success) {
      setError("Phase 3データの形式が不正です。最新マイグレーションを確認してください");
      setLoading(false);
      return;
    }
    setCourses(parsedCourses.data.map((course) => ({
      ...course,
      knowledge_items: course.knowledge_items.filter((item) => item.status !== "deleted"),
    })));
    setCandidates(parsedCandidates.data);
    setTaxonomyTerms(parsedTaxonomy.data.terms);
    setTaxonomyAssignments(parsedTaxonomy.data.assignments);
    setError(null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!hasActiveKnowledgeJobs(courses)) return;
    const timer = window.setInterval(() => void load(), 2_000);
    return () => window.clearInterval(timer);
  }, [courses, load]);

  const allItems = useMemo(
    () => courses.flatMap((course) => course.knowledge_items),
    [courses],
  );
  const itemById = useMemo(() => new Map(allItems.map((item) => [item.id, item])), [allItems]);
  const chapters = allItems.filter((item) =>
    item.hierarchy_level === "chapter" && (courseFilter === "all" || item.course_id === courseFilter),
  );
  const themes = allItems.filter((item) =>
    item.hierarchy_level === "theme"
    && (courseFilter === "all" || item.course_id === courseFilter)
    && (chapterFilter === "all" || isWithinHierarchy(item, chapterFilter, itemById)),
  );
  const visibleItems = allItems.filter((item) =>
    (courseFilter === "all" || item.course_id === courseFilter)
    && (chapterFilter === "all" || isWithinHierarchy(item, chapterFilter, itemById))
    && (themeFilter === "all" || isWithinHierarchy(item, themeFilter, itemById))
    && matchesMedicalTaxonomyFilter(item.id, taxonomyAssignments, taxonomyFilter),
  );

  const visibleCourseItemIds = new Set(allItems.filter((item) => courseFilter === "all" || item.course_id === courseFilter).map((item) => item.id));
  const visibleCourseAssignments = taxonomyAssignments.filter((assignment) => visibleCourseItemIds.has(assignment.knowledgeItemId));
  const classifiedCount = new Set(visibleCourseAssignments.filter((assignment) => assignment.reviewStatus !== "rejected").map((assignment) => assignment.knowledgeItemId)).size;
  const suggestedPendingCount = visibleCourseAssignments.filter((assignment) => assignment.reviewStatus === "suggested").length;

  async function generate(documentId: string) {
    setBusyId(documentId);
    setError(null);
    try {
      await processKnowledgeDocumentFully(documentId, (result) => {
        setProgress((current) => ({ ...current, [documentId]: result.progress }));
      });
      await load();
    } catch (generationError: unknown) {
      setError(generationError instanceof Error ? generationError.message : "Knowledge Item生成に失敗しました");
      await load();
    } finally {
      setBusyId(null);
      setProgress((current) => {
        const next = { ...current };
        delete next[documentId];
        return next;
      });
    }
  }

  async function act(item: KnowledgeItemRow, action: "approve" | "hide" | "delete") {
    if (action === "delete" && !window.confirm(`「${item.title}」を削除しますか？`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      await updateKnowledgeItem(item.id, action);
      await load();
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : "Knowledge Item操作に失敗しました");
    } finally {
      setBusyId(null);
    }
  }

  async function previewQuestions(item: KnowledgeItemRow, manualOverride: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast" | null = null) {
    setBusyId(item.id);
    setError(null);
    try {
      const direction = manualOverride === "cause_effect" ? causeEffectDirections[item.id] ?? null : null;
      const comparisonMode = manualOverride === "compare_contrast" ? comparisonModes[item.id] ?? null : null;
      const route = await previewQuestionRoute(item.id, manualOverride, routePreviews[item.id]?.selectedQuestionType ?? null, direction, comparisonMode);
      setRoutePreviews((current) => ({ ...current, [item.id]: route }));
      if (route.causeEffectDirection) setCauseEffectDirections((current) => ({ ...current, [item.id]: route.causeEffectDirection! }));
      if (route.comparisonMode) setComparisonModes((current) => ({ ...current, [item.id]: route.comparisonMode! }));
    } catch (generationError: unknown) {
      setError(generationError instanceof Error ? generationError.message : "問題形式を判定できませんでした");
    } finally {
      setBusyId(null);
    }
  }

  async function generateQuestions(item: KnowledgeItemRow, explicitRegeneration: boolean) {
    const route = routePreviews[item.id];
    if (!route) return;
    setBusyId(item.id);
    setError(null);
    try {
      await processLearningObject(item.id, { manualOverride: route.manualOverride, manualDirection: route.causeEffectDirection, manualComparisonMode: route.comparisonMode, explicitRegeneration });
      await load();
      setRoutePreviews((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    } catch (generationError: unknown) {
      setError(generationError instanceof Error ? generationError.message : "問題生成に失敗しました");
    } finally {
      setBusyId(null);
    }
  }

  async function mutateTaxonomy(body: Record<string, unknown>, busyKey: string) {
    setBusyId(busyKey);
    setError(null);
    try {
      const response = await fetch("/api/medical-taxonomy", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "医学分類を更新できませんでした");
      await load();
    } catch (taxonomyError: unknown) {
      setError(taxonomyError instanceof Error ? taxonomyError.message : "医学分類を更新できませんでした");
    } finally {
      setBusyId(null);
    }
  }

  function updateTaxonomyFilter(patch: Partial<MedicalTaxonomyFilter>) {
    const next = { ...taxonomyFilter, ...patch };
    setTaxonomyFilter(next);
    const filterCount = next.organSystem.length + next.knowledgeKind.length + next.clinicalTask.length + next.reviewStatus.length + (next.unclassified ? 1 : 0);
    trackClientProductEventBestEffort({
      eventName: "medical_taxonomy_filter_applied", eventVersion: 1, routeKey: "learning_object_list", entityIds: {},
      idempotencyKey: productEventIdempotencyKey("medical_taxonomy_filter_applied", `${Date.now()}:${filterCount}`),
      properties: { taxonomy_version: MEDICAL_TAXONOMY_VERSION, filter_count: filterCount },
    });
  }

  if (!supabase) return <SetupNotice />;
  if (loading) {
    return <div className="panel grid min-h-72 place-items-center"><span className="flex items-center gap-2 text-sm text-[var(--muted)]"><LoaderCircle className="animate-spin" size={18} />Knowledge Itemを読み込んでいます</span></div>;
  }

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs leading-5 text-red-800" role="alert">{error}</div>}

      <section className="panel p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-deep)]"><Sparkles size={18} /></span>
          <div>
            <h2 className="font-semibold">PDFからKnowledge Itemを生成</h2>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">ページ根拠を保持した小さなbatch単位で生成します。失敗時は未完了batchだけ再試行します。</p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {courses.flatMap((course) => course.documents.map((document) => {
            const job = document.processing_jobs.find((candidate) => candidate.job_type === "extract_knowledge");
            const canGenerate = document.extraction_status === "completed" && document.ocr_status !== "required";
            const runningProgress = progress[document.id] ?? job?.progress ?? 0;
            const busy = busyId === document.id;
            return (
              <article className="rounded-xl border border-[var(--line)] bg-white/50 p-4" key={document.id}>
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 shrink-0 text-[var(--accent-deep)]" size={17} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{document.filename}</p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">{course.title} · {knowledgeJobLabel(job)}</p>
                  </div>
                  {canGenerate && job?.status !== "completed" && job?.status !== "needs_review" && (
                    <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void generate(document.id)}>
                      {busy ? <LoaderCircle className="animate-spin" size={14} /> : job?.status === "failed" ? <RefreshCw size={14} /> : <Sparkles size={14} />}
                      {job?.status === "failed" ? "再試行" : job?.status === "processing" ? "続行" : "生成"}
                    </button>
                  )}
                </div>
                {(busy || job?.status === "processing" || job?.status === "failed") && (
                  <div className="mt-3">
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--paper-deep)]" role="progressbar" aria-valuenow={runningProgress} aria-valuemin={0} aria-valuemax={100}>
                      <div className={`h-full rounded-full ${job?.status === "failed" ? "bg-red-500" : "bg-[var(--accent)]"}`} style={{ width: `${runningProgress}%` }} />
                    </div>
                    {job?.error_message && <p className="mt-2 text-[11px] text-red-700">{job.error_message}</p>}
                  </div>
                )}
              </article>
            );
          }))}
        </div>
      </section>

      <section className="panel p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Knowledge map</p>
            <h2 className="mt-2 text-xl font-semibold tracking-[-.03em]">Knowledge Item一覧</h2>
          </div>
          <span className="text-xs text-[var(--muted)]">{visibleItems.length} items</span>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <FilterSelect label="教材" value={courseFilter} onChange={(value) => { setCourseFilter(value); setChapterFilter("all"); setThemeFilter("all"); }} options={courses.map((course) => ({ value: course.id, label: course.title }))} />
          <FilterSelect label="章" value={chapterFilter} onChange={(value) => { setChapterFilter(value); setThemeFilter("all"); }} options={chapters.map((item) => ({ value: item.id, label: item.title }))} />
          <FilterSelect label="テーマ" value={themeFilter} onChange={setThemeFilter} options={themes.map((item) => ({ value: item.id, label: item.title }))} />
        </div>
        <div className="mt-5 rounded-xl border border-[var(--line)] bg-white/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-sm font-semibold">医学分類 · {MEDICAL_TAXONOMY_VERSION}</p><p className="mt-1 text-[11px] text-[var(--muted)]">分類済み {classifiedCount} · 未分類 {Math.max(0, visibleCourseItemIds.size - classifiedCount)} · 確認待ち {suggestedPendingCount}</p></div>
            <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busyId === "taxonomy-backfill"} onClick={() => void mutateTaxonomy({ action: "backfill" }, "taxonomy-backfill")}><RefreshCw size={14} />既存categoryから安全に分類</button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <TaxonomyMultiSelect label="臓器系統" terms={taxonomyTerms.filter((term) => term.dimension === "organ_system")} value={taxonomyFilter.organSystem} onChange={(value) => updateTaxonomyFilter({ organSystem: value })} />
            <TaxonomyMultiSelect label="知識の種類" terms={taxonomyTerms.filter((term) => term.dimension === "knowledge_kind")} value={taxonomyFilter.knowledgeKind} onChange={(value) => updateTaxonomyFilter({ knowledgeKind: value })} />
            <TaxonomyMultiSelect label="臨床タスク" terms={taxonomyTerms.filter((term) => term.dimension === "clinical_task")} value={taxonomyFilter.clinicalTask} onChange={(value) => updateTaxonomyFilter({ clinicalTask: value })} />
            <label className="space-y-1.5"><span className="form-label">確認状態</span><select multiple className="form-input min-h-24" value={taxonomyFilter.reviewStatus} onChange={(event) => updateTaxonomyFilter({ reviewStatus: [...event.currentTarget.selectedOptions].map((option) => option.value as "suggested" | "confirmed" | "rejected") })}><option value="suggested">提案</option><option value="confirmed">確認済み</option><option value="rejected">却下</option></select></label>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={taxonomyFilter.unclassified} onChange={(event) => updateTaxonomyFilter({ unclassified: event.target.checked })} />未分類だけ表示</label>
          <p className="mt-2 text-[10px] text-[var(--faint)]">同じ軸の複数選択はOR、異なる軸はANDです。分類は習熟度を表しません。</p>
        </div>
      </section>

      {visibleItems.length === 0 ? (
        <div className="panel empty-state min-h-72 p-8">
          <div><Network className="mx-auto text-[var(--accent-deep)]" size={28} /><p className="mt-4 font-semibold">Knowledge Itemはまだありません</p><p className="mt-2 text-xs text-[var(--muted)]">抽出済みPDFから生成を開始してください。</p></div>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleItems.map((item) => {
            const itemCandidates = candidates.filter((candidate) => candidate.item_a_id === item.id || candidate.item_b_id === item.id);
            const parent = item.parent_id ? itemById.get(item.parent_id) : undefined;
            const busy = busyId === item.id;
            const routePreview = routePreviews[item.id];
            return (
              <article className={`panel p-5 sm:p-6 ${item.status === "hidden" ? "opacity-65" : ""}`} key={item.id}>
                <div className="flex flex-wrap items-start gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--paper-deep)] text-[var(--accent-deep)]"><ChevronRight size={16} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--paper-deep)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.08em]">{hierarchyLabel(item.hierarchy_level)}</span>
                      <StatusBadge status={item.status} />
                      <span className="text-[10px] font-semibold uppercase tracking-[.08em] text-[var(--faint)]">{item.importance} · confidence {Math.round(item.ai_confidence * 100)}%</span>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold tracking-[-.025em]">{item.title}</h3>
                    {parent && <p className="mt-1 text-[11px] text-[var(--muted)]">親: {parent.title}</p>}
                    <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{item.description}</p>
                    <KnowledgeTaxonomyEditor
                      itemId={item.id}
                      terms={taxonomyTerms}
                      assignments={taxonomyAssignments.filter((assignment) => assignment.knowledgeItemId === item.id)}
                      busy={busyId === `taxonomy:${item.id}`}
                      onMutate={(body) => mutateTaxonomy(body, `taxonomy:${item.id}`)}
                    />
                    <div className="mt-4 rounded-xl border border-[var(--line)] bg-white/55 p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--accent-deep)]">{item.source_document.filename} · p.{pageLabel(item)}</p>
                      <blockquote className="mt-2 text-xs leading-6 text-[var(--ink)]">{item.source_excerpt}</blockquote>
                      <p className="mt-2 text-[10px] text-[var(--faint)]">{item.source_chunk_ids.length} source chunk{item.source_chunk_ids.length === 1 ? "" : "s"}</p>
                    </div>
                    {routePreview && (
                      <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-sky-800">Question Router · {routePreview.routerVersion}</p>
                            <p className="mt-1 text-sm font-semibold">推奨: {questionTypeLabel(routePreview.selectedQuestionType)}</p>
                          </div>
                          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-sky-900">{duplicateControlLabelJa(routePreview.duplicateAction)}</span>
                        </div>
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-[11px] leading-5 text-sky-950">
                          {routePreview.reasonCodes.map((reason) => <li key={reason}>{questionRouteReasonLabelsJa[reason]}</li>)}
                        </ul>
                        <p className="mt-2 text-[10px] text-sky-800">分類: {routePreview.usedTaxonomy ? `${routePreview.taxonomyVersion}を使用` : "未使用"} · フォールバック: {routePreview.usedFallback ? "あり" : "なし"}{routePreview.requiresHumanReview ? " · 人による確認を推奨" : ""}</p>
                        {routePreview.causeEffectDirection && <p className="mt-2 text-[11px] font-semibold text-sky-950">方向: {routePreview.causeEffectDirection === "cause_to_effect" ? "原因 → 結果" : "結果 → 原因"}</p>}
                        {routePreview.comparisonMode && <div className="mt-2 text-[11px] text-sky-950"><p className="font-semibold">比較mode: {routePreview.comparisonMode}</p>{routePreview.comparisonSubjects && <p>対象: {routePreview.comparisonSubjects.subjectA} / {routePreview.comparisonSubjects.subjectB}</p>}<p>軸: {routePreview.comparisonAxes.join(" / ")}</p></div>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button className={`button-secondary min-h-9 px-3 py-1 text-xs ${routePreview.manualOverride === "atomic_qa" ? "ring-2 ring-sky-400" : ""}`} type="button" disabled={busy} onClick={() => void previewQuestions(item, "atomic_qa")}>Atomic Q&amp;Aへ変更</button>
                          <button className={`button-secondary min-h-9 px-3 py-1 text-xs ${routePreview.manualOverride === "cloze" ? "ring-2 ring-sky-400" : ""}`} type="button" disabled={busy} onClick={() => void previewQuestions(item, "cloze")}>Clozeへ変更</button>
                          <select className="form-input min-h-9 w-auto px-2 py-1 text-xs" aria-label="Cause/Effect方向" value={causeEffectDirections[item.id] ?? routePreview.causeEffectDirection ?? "cause_to_effect"} onChange={(event) => setCauseEffectDirections((current) => ({ ...current, [item.id]: event.target.value === "effect_to_cause" ? "effect_to_cause" : "cause_to_effect" }))}><option value="cause_to_effect">原因 → 結果</option><option value="effect_to_cause">結果 → 原因</option></select>
                          <button className={`button-secondary min-h-9 px-3 py-1 text-xs ${routePreview.manualOverride === "cause_effect" ? "ring-2 ring-sky-400" : ""}`} type="button" disabled={busy} onClick={() => void previewQuestions(item, "cause_effect")}>Cause/Effectへ変更</button>
                          <select className="form-input min-h-9 w-auto px-2 py-1 text-xs" aria-label="Compare/Contrast mode" value={comparisonModes[item.id] ?? routePreview.comparisonMode ?? "differences_only"} onChange={(event) => setComparisonModes((current) => ({ ...current, [item.id]: event.target.value as ComparisonMode }))}><option value="similarities_and_differences">類似点と相違点</option><option value="differences_only">相違点のみ</option><option value="choose_distinguishing_feature">識別点</option></select>
                          <button className={`button-secondary min-h-9 px-3 py-1 text-xs ${routePreview.manualOverride === "compare_contrast" ? "ring-2 ring-sky-400" : ""}`} type="button" disabled={busy} onClick={() => void previewQuestions(item, "compare_contrast")}>Compare/Contrastへ変更</button>
                          <button className="button-primary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void generateQuestions(item, routePreview.duplicateAction === "explicit_regeneration_required")}>
                            {busy ? <LoaderCircle className="animate-spin" size={14} /> : <Sparkles size={14} />}
                            {routePreview.duplicateAction === "explicit_regeneration_required" ? "候補として明示再生成" : routePreview.duplicateAction === "reuse_existing" || routePreview.duplicateAction === "skip_duplicate" ? "既存問題を使用" : "この形式で生成"}
                          </button>
                        </div>
                        <p className="mt-2 text-[10px] text-sky-800">形式変更は今回の生成だけに適用され、医学分類は変更しません。</p>
                      </div>
                    )}
                    {itemCandidates.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {itemCandidates.map((candidate) => (
                          <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-900" key={candidate.id}>
                            <AlertTriangle className="mt-0.5 shrink-0" size={14} />
                            <span><strong>{candidate.kind === "duplicate" ? "重複候補" : "矛盾候補"}</strong> · {Math.round(candidate.similarity_score * 100)}% — {candidate.rationale}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {item.status === "approved" && (
                      <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void previewQuestions(item)}><BookMarked size={14} />問題形式を確認</button>
                    )}
                    {item.status !== "approved" && (
                      <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void act(item, "approve")}><Check size={14} />確認</button>
                    )}
                    {item.status !== "hidden" && (
                      <button className="icon-button" type="button" disabled={busy} aria-label={`${item.title}を非公開`} onClick={() => void act(item, "hide")}><EyeOff size={15} /></button>
                    )}
                    <button className="icon-button" type="button" disabled={busy} aria-label={`${item.title}を削除`} onClick={() => void act(item, "delete")}>
                      {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Trash2 size={15} />}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TaxonomyMultiSelect({ label, terms, value, onChange }: {
  label: string;
  terms: readonly MedicalTaxonomyTerm[];
  value: readonly string[];
  onChange: (value: string[]) => void;
}) {
  return <label className="space-y-1.5"><span className="form-label">{label}</span><select multiple className="form-input min-h-24" value={[...value]} onChange={(event) => onChange([...event.currentTarget.selectedOptions].map((option) => option.value))}>{terms.map((term) => <option key={term.id} value={term.code}>{term.labelJa}</option>)}</select></label>;
}

function KnowledgeTaxonomyEditor({ itemId, terms, assignments, busy, onMutate }: {
  itemId: string;
  terms: readonly MedicalTaxonomyTerm[];
  assignments: readonly KnowledgeItemTaxonomyAssignment[];
  busy: boolean;
  onMutate: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [selectedTermId, setSelectedTermId] = useState("");
  const [organRole, setOrganRole] = useState<"primary" | "secondary">("primary");
  const selectedTerm = terms.find((term) => term.id === selectedTermId);
  const role = selectedTerm?.dimension === "exam_relevance" ? "secondary"
    : selectedTerm?.dimension === "organ_system" ? organRole : "primary";
  return (
    <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--paper-deep)]/45 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">医学分類</p><span className="text-[10px] text-[var(--faint)]">{MEDICAL_TAXONOMY_VERSION}</span></div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(medicalTaxonomyDimensionLabels).map(([dimension, label]) => {
          const dimensionAssignments = assignments.filter((assignment) => assignment.term.dimension === dimension);
          return <div className="rounded-lg bg-white/70 p-2.5" key={dimension}><p className="text-[10px] font-semibold text-[var(--muted)]">{label}</p><div className="mt-1.5 space-y-1">{dimensionAssignments.length === 0 ? <span className="text-[10px] text-[var(--faint)]">未分類</span> : dimensionAssignments.map((assignment) => <div key={assignment.id}><span className={`inline-flex rounded-full px-2 py-1 text-[10px] ${assignment.reviewStatus === "confirmed" ? "bg-emerald-100 text-emerald-800" : assignment.reviewStatus === "rejected" ? "bg-slate-100 text-slate-500 line-through" : "bg-amber-100 text-amber-900"}`}>{assignment.term.labelJa}</span><p className="mt-1 text-[9px] text-[var(--faint)]">{assignment.assignmentRole === "primary" ? "主分類" : "副分類"} · {taxonomyReviewLabel(assignment.reviewStatus)} · {taxonomySourceLabel(assignment.assignmentSource)}</p>{assignment.reviewStatus === "suggested" && <span className="mt-1 flex gap-1"><button className="text-[10px] underline" disabled={busy} type="button" onClick={() => void onMutate({ action: "confirm", assignmentId: assignment.id })}>確認</button><button className="text-[10px] underline" disabled={busy} type="button" onClick={() => void onMutate({ action: "reject", assignmentId: assignment.id })}>却下</button></span>}<button className="mt-1 text-[10px] text-red-700 underline" disabled={busy} type="button" onClick={() => void onMutate({ action: "delete", assignmentId: assignment.id })}>削除</button></div>)}</div></div>;
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-56 flex-1 space-y-1"><span className="form-label">分類を追加</span><select className="form-input" value={selectedTermId} onChange={(event) => setSelectedTermId(event.target.value)}><option value="">用語を選択</option>{Object.entries(medicalTaxonomyDimensionLabels).map(([dimension, label]) => <optgroup key={dimension} label={label}>{terms.filter((term) => term.dimension === dimension).map((term) => <option key={term.id} value={term.id}>{term.labelJa}</option>)}</optgroup>)}</select></label>
        {selectedTerm?.dimension === "organ_system" && <label className="space-y-1"><span className="form-label">役割</span><select className="form-input" value={organRole} onChange={(event) => setOrganRole(event.target.value === "secondary" ? "secondary" : "primary")}><option value="primary">主分類（置換）</option><option value="secondary">副分類（追加）</option></select></label>}
        <button className="button-secondary min-h-10 px-3 text-xs" type="button" disabled={busy || !selectedTerm} onClick={() => selectedTerm && void onMutate({ action: "add", knowledgeItemId: itemId, taxonomyTermId: selectedTerm.id, assignmentRole: role, replacePrimary: role === "primary" })}>追加</button>
      </div>
    </div>
  );
}

function taxonomyReviewLabel(status: KnowledgeItemTaxonomyAssignment["reviewStatus"]): string {
  return { suggested: "提案", confirmed: "確認済み", rejected: "却下" }[status];
}

function taxonomySourceLabel(source: KnowledgeItemTaxonomyAssignment["assignmentSource"]): string {
  return { deterministic_backfill: "既存category", generation: "生成", user: "ユーザー", sample_template: "サンプル" }[source];
}

function FilterSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return <label className="space-y-1.5"><span className="form-label">{label}</span><select className="form-input" value={value} onChange={(event) => onChange(event.target.value)}><option value="all">すべて</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

function isWithinHierarchy(
  item: KnowledgeItemRow,
  ancestorId: string,
  itemById: ReadonlyMap<string, KnowledgeItemRow>,
): boolean {
  let current: KnowledgeItemRow | undefined = item;
  const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    if (current.id === ancestorId) return true;
    visited.add(current.id);
    current = current.parent_id ? itemById.get(current.parent_id) : undefined;
  }
  const ancestor = itemById.get(ancestorId);
  return ancestor ? item.hierarchy_path.includes(ancestor.title) : false;
}

function hasActiveKnowledgeJobs(courses: readonly CourseRow[]): boolean {
  return courses.some((course) => course.documents.some((document) =>
    document.processing_jobs.some((job) => job.job_type === "extract_knowledge" && job.status === "processing"),
  ));
}

function knowledgeJobLabel(job: z.infer<typeof jobSchema> | undefined): string {
  if (!job) return "未生成";
  if (job.status === "completed") return "生成完了";
  if (job.status === "needs_review") return "確認事項あり";
  if (job.status === "failed") return `失敗 · attempt ${job.attempt_count}`;
  if (job.status === "processing") return `${knowledgeStepLabel(job.current_step)} · ${job.progress}%`;
  return "処理待ち";
}

function knowledgeStepLabel(step: string): string {
  const labels: Record<string, string> = {
    loading_chunks: "chunk読込",
    extracting_knowledge: "Knowledge抽出",
    validating_output: "Zod・根拠検証",
    persisting_items: "段階保存",
    detecting_candidates: "重複・矛盾検出",
    linking_hierarchy: "階層化",
    finalizing_knowledge: "完了処理",
  };
  return labels[step] ?? "処理中";
}

function hierarchyLabel(level: KnowledgeItemRow["hierarchy_level"]): string {
  return { chapter: "章", heading: "見出し", theme: "テーマ", concept: "概念" }[level];
}

function pageLabel(item: KnowledgeItemRow): string {
  return item.source_page_start === item.source_page_end
    ? String(item.source_page_start)
    : `${item.source_page_start}–${item.source_page_end}`;
}

function questionTypeLabel(type: "atomic_qa" | "cloze" | "cause_effect" | "compare_contrast"): string {
  return type === "atomic_qa" ? "Atomic Q&A" : type === "cloze" ? "Cloze（穴埋め）" : type === "cause_effect" ? "Cause/Effect（因果）" : "Compare/Contrast（比較）";
}

function StatusBadge({ status }: { status: KnowledgeItemRow["status"] }) {
  const labels = { draft: "下書き", needs_review: "要確認", approved: "確認済み", hidden: "非公開", deleted: "削除済み" };
  const styles = status === "approved"
    ? "bg-emerald-100 text-emerald-800"
    : status === "needs_review" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${styles}`}>{labels[status]}</span>;
}
