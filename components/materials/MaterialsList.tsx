"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpenText,
  CheckCircle2,
  FileText,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { z } from "zod";
import { SetupNotice } from "@/components/ui/SetupNotice";
import { createClient } from "@/lib/supabase/client";
import {
  createPdfUploadGateway,
  deletePdfDocument,
} from "@/lib/supabase/pdf-upload-client";

const jobSchema = z.object({
  id: z.uuid(),
  status: z.enum(["pending", "processing", "completed", "failed", "needs_review", "cancelled"]),
  current_step: z.string(),
  progress: z.number().int().min(0).max(100),
  attempt_count: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
});

const documentSchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  page_count: z.number().int().positive().nullable(),
  text_character_count: z.number().int().nonnegative(),
  extraction_status: z.enum(["pending", "processing", "completed", "failed", "needs_review", "cancelled"]),
  ocr_status: z.enum(["not_required", "required", "pending", "completed", "failed"]),
  processing_error: z.string().nullable(),
  uploaded_at: z.string(),
  processing_jobs: z.array(jobSchema),
});

const courseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  subject: z.string(),
  documents: z.array(documentSchema),
});

type CourseRow = z.infer<typeof courseSchema>;
type DocumentRow = z.infer<typeof documentSchema>;

export function MaterialsList() {
  const supabase = createClient();
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase
      .from("courses")
      .select(`
        id, title, subject,
        documents (
          id, filename, page_count, text_character_count,
          extraction_status, ocr_status, processing_error, uploaded_at,
          processing_jobs (
            id, status, current_step, progress, attempt_count, error_message
          )
        )
      `)
      .order("created_at", { ascending: false });
    if (queryError) {
      setError(`教材を読み込めませんでした: ${queryError.message}`);
      setLoading(false);
      return;
    }
    const parsed = z.array(courseSchema).safeParse(data as unknown);
    if (!parsed.success) {
      setError("教材データの形式が不正です。Phase 2マイグレーションを確認してください");
      setLoading(false);
      return;
    }
    setCourses(parsed.data);
    setError(null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!supabase || !hasActiveJobs(courses)) return;
    const timer = window.setInterval(() => void load(), 2_000);
    return () => window.clearInterval(timer);
  }, [courses, load, supabase]);

  async function retry(documentId: string) {
    if (!supabase) return;
    setBusyDocumentId(documentId);
    setError(null);
    try {
      await createPdfUploadGateway(supabase).processDocument(
        documentId,
        () => void load(),
      );
      await load();
    } catch (retryError: unknown) {
      setError(retryError instanceof Error ? retryError.message : "再試行に失敗しました");
      await load();
    } finally {
      setBusyDocumentId(null);
    }
  }

  async function remove(document: DocumentRow) {
    if (!window.confirm(`「${document.filename}」と抽出データを削除しますか？`)) return;
    setBusyDocumentId(document.id);
    setError(null);
    try {
      await deletePdfDocument(document.id);
      await load();
    } catch (deleteError: unknown) {
      setError(deleteError instanceof Error ? deleteError.message : "削除に失敗しました");
    } finally {
      setBusyDocumentId(null);
    }
  }

  if (!supabase) return <SetupNotice />;
  if (loading) {
    return <div className="panel grid min-h-64 place-items-center"><span className="flex items-center gap-2 text-sm text-[var(--muted)]"><LoaderCircle className="animate-spin" size={18} />教材を読み込んでいます</span></div>;
  }

  if (courses.length === 0) {
    return (
      <div className="panel empty-state min-h-80 p-8">
        <div>
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-deep)]"><BookOpenText size={21} /></span>
          <p className="mt-4 font-semibold">教材はまだありません</p>
          <p className="mt-2 text-xs text-[var(--muted)]">最初のPDFを追加すると処理状況がここに残ります。</p>
          <Link className="button-primary mt-5" href="/upload"><Upload size={15} /> PDFを追加</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">{error}</div>}
      {courses.map((course) => (
        <section className="panel overflow-hidden" key={course.id}>
          <header className="border-b border-[var(--line)] p-5 sm:p-6">
            <p className="eyebrow">{course.subject || "Uncategorized"}</p>
            <div className="mt-2 flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold tracking-[-.03em]">{course.title}</h2>
              <span className="text-xs text-[var(--muted)]">{course.documents.length} PDF</span>
            </div>
          </header>
          <ul className="divide-y divide-[var(--line)]">
            {course.documents.map((document) => {
              const job = document.processing_jobs[0];
              const busy = busyDocumentId === document.id;
              return (
                <li className="p-5 sm:p-6" key={document.id}>
                  <div className="flex flex-wrap items-start gap-4">
                    <DocumentStatusIcon status={document.extraction_status} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{document.filename}</p>
                      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{statusMessage(document, job)}</p>
                      <div className="mt-3 flex flex-wrap gap-3 text-[10px] font-medium uppercase tracking-[.08em] text-[var(--faint)]">
                        <span>{document.page_count ? `${document.page_count} pages` : "pages —"}</span>
                        <span>{document.text_character_count.toLocaleString()} chars</span>
                        <span>{job ? `attempt ${job.attempt_count}` : "queued"}</span>
                      </div>
                    </div>
                    {(document.extraction_status === "failed" || document.extraction_status === "processing") && (
                      <button className="button-secondary min-h-9 px-3 py-1.5 text-xs" type="button" disabled={busy} onClick={() => void retry(document.id)}>
                        {busy ? <LoaderCircle className="animate-spin" size={14} /> : <RefreshCw size={14} />} 再試行
                      </button>
                    )}
                    <button className="icon-button" type="button" disabled={busy} aria-label={`${document.filename}を削除`} onClick={() => void remove(document)}>
                      {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Trash2 size={15} />}
                    </button>
                    {job && job.status !== "completed" && job.status !== "needs_review" && (
                      <div className="w-full pl-13">
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--paper-deep)]" role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100}>
                          <div className="h-full rounded-full bg-[var(--accent)] transition-[width]" style={{ width: `${job.progress}%` }} />
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function hasActiveJobs(courses: readonly CourseRow[]): boolean {
  return courses.some((course) =>
    course.documents.some((document) =>
      document.processing_jobs.some((job) => job.status === "pending" || job.status === "processing"),
    ),
  );
}

function statusMessage(document: DocumentRow, job: DocumentRow["processing_jobs"][number] | undefined): string {
  if (document.ocr_status === "required") return "OCRが必要です。今回のPhaseではOCR処理を行いません";
  if (document.extraction_status === "completed") return "ページ番号付きテキストの保存が完了しました";
  if (document.extraction_status === "failed") return job?.error_message || document.processing_error || "PDF処理に失敗しました";
  if (job?.status === "processing") return `${stepLabel(job.current_step)} · ${job.progress}%`;
  return "処理待ちです";
}

function stepLabel(step: string): string {
  const labels: Record<string, string> = {
    queued: "処理待ち",
    validating_file: "サーバー検証",
    extracting_pages: "ページ抽出",
    checking_ocr: "OCR判定",
    persisting_chunks: "ページ保存",
    finalizing_document: "完了処理",
  };
  return labels[step] ?? "処理中";
}

function DocumentStatusIcon({ status }: { status: DocumentRow["extraction_status"] }) {
  const className = "grid size-10 shrink-0 place-items-center rounded-xl";
  if (status === "completed") return <span className={`${className} bg-emerald-100 text-emerald-700`}><CheckCircle2 size={18} /></span>;
  if (status === "failed" || status === "needs_review") return <span className={`${className} bg-amber-100 text-amber-700`}><AlertTriangle size={18} /></span>;
  if (status === "processing") return <span className={`${className} bg-[var(--accent-soft)] text-[var(--accent-deep)]`}><LoaderCircle className="animate-spin" size={18} /></span>;
  return <span className={`${className} bg-[var(--paper-deep)] text-[var(--muted)]`}><FileText size={18} /></span>;
}
