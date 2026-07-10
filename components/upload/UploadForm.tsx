"use client";

import { useRef, useState } from "react";
import {
  CalendarDays,
  FileText,
  Info,
  ShieldAlert,
  UploadCloud,
  X,
} from "lucide-react";
import {
  hasPdfHeader,
  safePdfFilename,
  validatePdfMetadata,
} from "@/features/pdf/validation";

type SelectedPdf = {
  id: string;
  originalName: string;
  safeName: string;
  size: number;
};

export function UploadForm() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SelectedPdf[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  async function selectFiles(fileList: FileList | null) {
    if (!fileList) return;
    const nextFiles: SelectedPdf[] = [];
    const nextErrors: string[] = [];

    for (const file of Array.from(fileList)) {
      const metadata = validatePdfMetadata(file);
      if (!metadata.ok) {
        nextErrors.push(`${file.name}: ${metadata.errors.join("、")}`);
        continue;
      }

      const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      if (!hasPdfHeader(header)) {
        nextErrors.push(`${file.name}: PDFヘッダーを確認できませんでした`);
        continue;
      }

      nextFiles.push({
        id: `${file.name}-${file.lastModified}-${file.size}`,
        originalName: file.name,
        safeName: safePdfFilename(file.name),
        size: file.size,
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

  function removeFile(id: string) {
    setFiles((current) => current.filter((file) => file.id !== id));
  }

  return (
    <form className="space-y-6" onSubmit={(event) => event.preventDefault()}>
      <section className="panel p-5 sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="step-number">01</p>
            <h2 className="mt-2 text-xl font-semibold tracking-[-0.03em]">PDFを選ぶ</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              テキストが埋め込まれたPDFを複数選択できます。1ファイル25MBまで。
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
          <ul className="mt-4 space-y-2" aria-label="選択済みPDF">
            {files.map((file) => (
              <li className="file-row" key={file.id}>
                <span className="grid size-9 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-deep)]">
                  <FileText size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{file.originalName}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {(file.size / 1024 / 1024).toFixed(1)} MB · {file.safeName}
                  </span>
                </span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`${file.originalName}を削除`}
                  onClick={() => removeFile(file.id)}
                >
                  <X size={16} />
                </button>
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
            生成する問題の粒度と、復習の優先順位に使います。
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="form-label">教材名</span>
            <input className="form-input mt-2" placeholder="例：認知心理学 第1〜5章" />
          </label>
          <label>
            <span className="form-label">科目</span>
            <input className="form-input mt-2" placeholder="例：心理学" />
          </label>
          <label>
            <span className="form-label">学習モード</span>
            <select className="form-input mt-2" defaultValue="general">
              <option value="general">一般</option>
              <option value="medicine">医学</option>
              <option value="language">語学</option>
              <option value="law">法律</option>
              <option value="history">歴史</option>
              <option value="science">科学</option>
              <option value="custom">カスタム</option>
            </select>
          </label>
          <label>
            <span className="form-label">試験日</span>
            <span className="relative mt-2 block">
              <CalendarDays className="pointer-events-none absolute left-3 top-3.5 text-[var(--muted)]" size={16} />
              <input className="form-input pl-10" type="date" />
            </span>
          </label>
          <label>
            <span className="form-label">1日の学習時間</span>
            <select className="form-input mt-2" defaultValue="30">
              <option value="15">15分</option>
              <option value="30">30分</option>
              <option value="45">45分</option>
              <option value="60">60分</option>
              <option value="90">90分</option>
            </select>
          </label>
          <label>
            <span className="form-label">習熟度</span>
            <select className="form-input mt-2" defaultValue="beginner">
              <option value="beginner">初学者</option>
              <option value="intermediate">中級者</option>
              <option value="advanced">上級者</option>
            </select>
          </label>
          <label>
            <span className="form-label">学習の重点</span>
            <select className="form-input mt-2" defaultValue="memory">
              <option value="memory">暗記重視</option>
              <option value="understanding">理解重視</option>
              <option value="practice">実践重視</option>
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="form-label">学習目的</span>
            <textarea
              className="form-input mt-2 min-h-24 resize-y"
              placeholder="この教材で、何をできるようになりたいですか？"
            />
          </label>
        </div>
      </section>

      <div className="security-callout">
        <ShieldAlert size={20} aria-hidden="true" />
        <div>
          <p className="font-semibold">個人情報・患者情報を含むPDFはアップロードしないでください</p>
          <p className="mt-1 text-xs leading-5 opacity-80">
            Phase 1では画面とローカル検証のみ有効です。Storage保存とPDF解析はPhase 2で接続します。
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse items-stretch justify-between gap-4 sm:flex-row sm:items-center">
        <p className="inline-flex items-center gap-2 text-xs text-[var(--muted)]">
          <Info size={15} /> 選択内容はまだサーバーへ送信されません
        </p>
        <button className="button-primary" type="button" disabled>
          解析を開始（Phase 2）
        </button>
      </div>
    </form>
  );
}
