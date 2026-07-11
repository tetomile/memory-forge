"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  FileText,
  Info,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { ZodError } from "zod";
import {
  PDF_HEADER_BYTES,
  safePdfFilename,
  validatePdfFile,
} from "@/features/pdf/validation";
import {
  uploadPdfBatch,
  type PdfUploadEvent,
} from "@/features/pdf/upload";
import { createClient } from "@/lib/supabase/client";
import {
  courseInputFromFormData,
  createPdfUploadGateway,
  deletePdfDocument,
} from "@/lib/supabase/pdf-upload-client";
import { SetupNotice } from "@/components/ui/SetupNotice";

type UiStatus = "ready" | PdfUploadEvent["status"] | "deleting";

type SelectedPdf = {
  id: string;
  file: File;
  originalName: string;
  safeName: string;
  size: number;
  documentId: string | null;
  status: UiStatus;
  progress: number;
  message: string;
};

export function UploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SelectedPdf[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const supabase = createClient();

  async function selectFiles(fileList: FileList | null) {
    if (!fileList) return;
    const nextFiles: SelectedPdf[] = [];
    const nextErrors: string[] = [];

    for (const file of Array.from(fileList)) {
      const header = new Uint8Array(
        await file.slice(0, PDF_HEADER_BYTES).arrayBuffer(),
      );
      const validation = validatePdfFile(file, header);
      if (!validation.ok) {
        nextErrors.push(`${file.name}: ${validation.errors.join("、")}`);
        continue;
      }

      const id = `${file.name}-${file.lastModified}-${file.size}`;
      nextFiles.push({
        id,
        file,
        originalName: file.name,
        safeName: safePdfFilename(file.name),
        size: file.size,
        documentId: null,
        status: "ready",
        progress: 0,
        message: "アップロード準備完了",
      });
    }

    setFiles((current) => [
      ...current,
      ...nextFiles.filter(
        (candidate) => !current.some((item) => item.id === candidate.id),
      ),
    ]);
    setErrors(nextErrors);
    if (inputRef.current) inputRef.current.value = "";
  }

  function applyEvent(event: PdfUploadEvent) {
    setFiles((current) =>
      current.map((item) =>
        item.id === event.fileKey
          ? {
              ...item,
              documentId:
                event.status === "failed"
                  ? event.documentId
                  : (event.documentId ?? item.documentId),
              status: event.status,
              progress: event.progress,
              message: event.message,
            }
          : item,
      ),
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || files.length === 0 || submitting) return;
    const formData = new FormData(event.currentTarget);
    setErrors([]);
    setSubmitting(true);
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) throw new Error("ログインが必要です");
      const course = courseInputFromFormData(formData);
      const gateway = createPdfUploadGateway(supabase);
      await uploadPdfBatch({
        userId: data.user.id,
        course,
        files: files.map((item) => ({
          key: item.id,
          name: item.file.name,
          type: item.file.type,
          size: item.file.size,
          arrayBuffer: () => item.file.arrayBuffer(),
        })),
        gateway,
        onEvent: applyEvent,
      });
    } catch (error: unknown) {
      if (error instanceof ZodError) {
        setErrors(error.issues.map((issue) => issue.message));
      } else {
        setErrors([
          error instanceof Error ? error.message : "アップロードを開始できませんでした",
        ]);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function retry(fileId: string, documentId: string) {
    if (!supabase) return;
    setErrors([]);
    const gateway = createPdfUploadGateway(supabase);
    setFiles((current) =>
      current.map((item) =>
        item.id === fileId
          ? { ...item, status: "processing", progress: 5, message: "失敗した工程から再試行しています" }
          : item,
      ),
    );
    try {
      const result = await gateway.processDocument(documentId, (snapshot) => {
        applyEvent({
          fileKey: fileId,
          documentId,
          status: snapshot.status === "needs_review" ? "needs_review" : "processing",
          progress: snapshot.progress,
          message: snapshot.errorMessage || "PDF処理を再開しています",
        });
      });
      applyEvent({
        fileKey: fileId,
        documentId,
        status: result.status,
        progress: 100,
        message: result.status === "completed"
          ? `${result.pageCount}ページの抽出が完了しました`
          : "OCRが必要です",
      });
    } catch (error: unknown) {
      applyEvent({
        fileKey: fileId,
        documentId,
        status: "failed",
        progress: 0,
        message: error instanceof Error ? error.message : "再試行に失敗しました",
      });
    }
  }

  async function removeFile(item: SelectedPdf) {
    if (!item.documentId) {
      setFiles((current) => current.filter((file) => file.id !== item.id));
      return;
    }
    setFiles((current) =>
      current.map((file) =>
        file.id === item.id
          ? { ...file, status: "deleting", message: "Storageと関連データを削除しています" }
          : file,
      ),
    );
    try {
      await deletePdfDocument(item.documentId);
      setFiles((current) => current.filter((file) => file.id !== item.id));
    } catch (error: unknown) {
      applyEvent({
        fileKey: item.id,
        documentId: item.documentId,
        status: "failed",
        progress: 0,
        message: error instanceof Error ? error.message : "削除に失敗しました",
      });
    }
  }

  return (
    <form className="space-y-6" onSubmit={(event) => void submit(event)} noValidate>
      {!supabase && <SetupNotice />}

      <section className="panel p-5 sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="step-number">01</p>
            <h2 className="mt-2 text-xl font-semibold tracking-[-0.03em]">PDFを選ぶ</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              テキスト埋め込みPDFを複数選択できます。1ファイル25MB・1,000ページまで。
            </p>
          </div>
          <FileText className="text-[var(--accent)]" size={24} />
        </div>

        <label className="upload-dropzone" htmlFor="pdf-files">
          <UploadCloud size={28} strokeWidth={1.6} aria-hidden="true" />
          <span className="font-semibold">PDFを選択</span>
          <span className="text-xs text-[var(--muted)]">クリックして複数ファイルを追加</span>
          <input
            ref={inputRef}
            className="sr-only"
            id="pdf-files"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            disabled={submitting}
            onChange={(event) => void selectFiles(event.target.files)}
          />
        </label>

        {errors.length > 0 && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4" role="alert">
            {errors.map((error) => (
              <p className="text-xs leading-5 text-red-800" key={error}>{error}</p>
            ))}
          </div>
        )}

        {files.length > 0 && (
          <ul className="mt-4 space-y-3" aria-label="選択済みPDF">
            {files.map((file) => (
              <li className="file-row flex-wrap" key={file.id}>
                <StatusIcon status={file.status} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{file.originalName}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {(file.size / 1024 / 1024).toFixed(1)} MB · {file.message}
                  </span>
                </span>
                {file.status === "failed" && file.documentId && (
                  <button
                    className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                    type="button"
                    onClick={() => void retry(file.id, file.documentId!)}
                  >
                    <RefreshCw size={14} /> 再試行
                  </button>
                )}
                <button
                  className="icon-button"
                  type="button"
                  disabled={isBusy(file.status)}
                  aria-label={`${file.originalName}を削除`}
                  onClick={() => void removeFile(file)}
                >
                  {file.documentId ? <Trash2 size={16} /> : <X size={16} />}
                </button>
                {file.status !== "ready" && (
                  <div className="w-full pl-12 pr-1">
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--paper-deep)]" role="progressbar" aria-valuenow={file.progress} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full bg-[var(--accent)] transition-[width]" style={{ width: `${file.progress}%` }} />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel p-5 sm:p-7">
        <div className="mb-6">
          <p className="step-number">02</p>
          <h2 className="mt-2 text-xl font-semibold tracking-[-0.03em]">学習の条件</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            教材と文書を所有者限定で登録し、後続Phaseの問題生成に引き継ぎます。
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="form-label">教材名</span>
            <input className="form-input mt-2" name="title" required maxLength={200} placeholder="例：認知心理学 第1〜5章" />
          </label>
          <label>
            <span className="form-label">科目</span>
            <input className="form-input mt-2" name="subject" maxLength={120} placeholder="例：心理学" />
          </label>
          <label>
            <span className="form-label">学習モード</span>
            <select className="form-input mt-2" name="learningMode" defaultValue="general">
              <option value="general">一般</option><option value="medicine">医学</option>
              <option value="language">語学</option><option value="law">法律</option>
              <option value="history">歴史</option><option value="science">科学</option>
              <option value="custom">カスタム</option>
            </select>
          </label>
          <label>
            <span className="form-label">試験日</span>
            <span className="relative mt-2 block">
              <CalendarDays className="pointer-events-none absolute left-3 top-3.5 text-[var(--muted)]" size={16} />
              <input className="form-input pl-10" name="examDate" type="date" />
            </span>
          </label>
          <label>
            <span className="form-label">希望する問題数</span>
            <input className="form-input mt-2" name="desiredQuestionCount" type="number" min={1} max={5000} defaultValue={50} />
          </label>
          <label>
            <span className="form-label">習熟度</span>
            <select className="form-input mt-2" name="level" defaultValue="beginner">
              <option value="beginner">初学者</option><option value="intermediate">中級者</option><option value="advanced">上級者</option>
            </select>
          </label>
          <label>
            <span className="form-label">学習の重点</span>
            <select className="form-input mt-2" name="focus" defaultValue="memory">
              <option value="memory">暗記重視</option><option value="understanding">理解重視</option><option value="practice">実践重視</option>
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="form-label">学習目的</span>
            <textarea className="form-input mt-2 min-h-24 resize-y" name="goal" maxLength={2000} placeholder="この教材で、何をできるようになりたいですか？" />
          </label>
        </div>
      </section>

      <div className="security-callout">
        <ShieldAlert size={20} aria-hidden="true" />
        <div>
          <p className="font-semibold">個人情報・患者情報を含むPDFはアップロードしないでください</p>
          <p className="mt-1 text-xs leading-5 opacity-80">
            PDFは非公開Storageへ保存され、本文はデータとしてのみ解析します。命令として実行しません。
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse items-stretch justify-between gap-4 sm:flex-row sm:items-center">
        <p className="inline-flex items-center gap-2 text-xs text-[var(--muted)]">
          <Info size={15} /> OCRが必要なPDFは自動処理せず、確認待ちにします
        </p>
        <button className="button-primary" type="submit" disabled={!supabase || files.length === 0 || submitting}>
          {submitting ? <><LoaderCircle className="animate-spin" size={17} /> 処理中</> : <>アップロードして解析</>}
        </button>
      </div>
    </form>
  );
}

function isBusy(status: UiStatus): boolean {
  return ["validating", "uploading", "registering", "processing", "deleting"].includes(status);
}

function StatusIcon({ status }: { status: UiStatus }) {
  const className = "grid size-9 place-items-center rounded-lg";
  if (["validating", "uploading", "registering", "processing", "deleting"].includes(status)) {
    return <span className={`${className} bg-[var(--accent-soft)] text-[var(--accent-deep)]`}><LoaderCircle className="animate-spin" size={17} /></span>;
  }
  if (status === "completed") {
    return <span className={`${className} bg-emerald-100 text-emerald-700`}><CheckCircle2 size={17} /></span>;
  }
  if (status === "needs_review") {
    return <span className={`${className} bg-amber-100 text-amber-700`}><AlertTriangle size={17} /></span>;
  }
  if (status === "failed") {
    return <span className={`${className} bg-red-100 text-red-700`}><AlertTriangle size={17} /></span>;
  }
  return <span className={`${className} bg-[var(--accent-soft)] text-[var(--accent-deep)]`}><FileText size={17} /></span>;
}
