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
  processLearningObject,
  regenerateLearningObject,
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
    const [courseResult, candidateResult] = await Promise.all([
      supabase
        .from("courses")
        .select(COURSE_KNOWLEDGE_SELECT)
        .order("created_at", { ascending: false }),
      supabase
        .from("knowledge_item_candidate_links")
        .select("id, course_id, item_a_id, item_b_id, kind, similarity_score, rationale, review_status")
        .eq("review_status", "pending"),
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
    if (!parsedCourses.success || !parsedCandidates.success) {
      setError("Phase 3データの形式が不正です。最新マイグレーションを確認してください");
      setLoading(false);
      return;
    }
    setCourses(parsedCourses.data.map((course) => ({
      ...course,
      knowledge_items: course.knowledge_items.filter((item) => item.status !== "deleted"),
    })));
    setCandidates(parsedCandidates.data);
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
    && (themeFilter === "all" || isWithinHierarchy(item, themeFilter, itemById)),
  );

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

  async function generateQuestions(item: KnowledgeItemRow, regenerate = false) {
    setBusyId(item.id);
    setError(null);
    try {
      if (regenerate) {
        await regenerateLearningObject({ target: "knowledge_item", knowledgeItemId: item.id, forceType: null });
      } else {
        await processLearningObject(item.id);
      }
    } catch (generationError: unknown) {
      setError(generationError instanceof Error ? generationError.message : "問題生成に失敗しました");
    } finally {
      setBusyId(null);
    }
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
                    <div className="mt-4 rounded-xl border border-[var(--line)] bg-white/55 p-4">
                      <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--accent-deep)]">{item.source_document.filename} · p.{pageLabel(item)}</p>
                      <blockquote className="mt-2 text-xs leading-6 text-[var(--ink)]">{item.source_excerpt}</blockquote>
                      <p className="mt-2 text-[10px] text-[var(--faint)]">{item.source_chunk_ids.length} source chunk{item.source_chunk_ids.length === 1 ? "" : "s"}</p>
                    </div>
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
                      <>
                        <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void generateQuestions(item)}><BookMarked size={14} />問題生成</button>
                        <button className="icon-button" type="button" disabled={busy} aria-label={`${item.title}から問題を再生成`} onClick={() => void generateQuestions(item, true)}><RefreshCw size={15} /></button>
                      </>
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

function StatusBadge({ status }: { status: KnowledgeItemRow["status"] }) {
  const labels = { draft: "下書き", needs_review: "要確認", approved: "確認済み", hidden: "非公開", deleted: "削除済み" };
  const styles = status === "approved"
    ? "bg-emerald-100 text-emerald-800"
    : status === "needs_review" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${styles}`}>{labels[status]}</span>;
}
