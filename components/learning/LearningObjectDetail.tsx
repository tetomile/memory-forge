"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  ExternalLink,
  EyeOff,
  FileText,
  LoaderCircle,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { z } from "zod";
import { SetupNotice } from "@/components/ui/SetupNotice";
import { LearningObjectFeedback } from "@/components/learning/LearningObjectFeedback";
import { MedicalTaxonomyBadges } from "@/components/medical-taxonomy/MedicalTaxonomyBadges";
import {
  learningObjectStatusSchema,
  learningObjectTypeSchema,
  learningObjectValidationStatusSchema,
  regenerationScopeSchema,
} from "@/features/learning/schema";
import {
  generationProvenanceSchema,
  isGenerationVersionSnapshot,
} from "@/features/generation-versioning/schema";
import { knowledgeImportanceSchema } from "@/features/knowledge/schema";
import {
  groundingQualityFlagSchema,
  groundingQualityFlagLabel,
  groundingStatusLabel,
  groundingStatusSchema,
} from "@/features/grounding/quality";
import {
  actOnLearningObjects,
  editLearningObject,
  openLearningObjectSource,
  revalidateLearningObjectGrounding,
  regenerateLearningObject,
} from "@/lib/supabase/learning-client";
import { createClient } from "@/lib/supabase/client";
import { causeEffectDirectionSchema } from "@/features/cause-effect/schema";
import { comparisonAxisSchema, comparisonDifferenceSchema, comparisonModeSchema, comparisonSimilaritySchema, type ComparisonAxis } from "@/features/compare-contrast/schema";

const detailSchema = z.object({
  id: z.uuid(),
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
  source_page_start: z.number().int().positive(),
  source_page_end: z.number().int().positive(),
  source_excerpt: z.string(),
  source_chunk_ids: z.array(z.uuid()),
  grounding_status: groundingStatusSchema,
  grounding_flags: z.array(groundingQualityFlagSchema),
  grounding_checked_at: z.string().nullable(),
  grounding_version: z.number().int().nonnegative(),
  schema_version: z.enum(["learning-object-v1", "cause-effect-v1", "compare-contrast-v1"]),
  generation_provenance: generationProvenanceSchema,
  status: learningObjectStatusSchema,
  user_edited: z.boolean(),
  is_regeneration_candidate: z.boolean(),
  generated_at: z.string(),
  updated_at: z.string(),
  knowledge_item: z.object({ id: z.uuid(), title: z.string() }),
  source_document: z.object({ filename: z.string() }),
});

const revisionSchema = z.object({
  id: z.uuid(),
  previous_data: z.record(z.string(), z.unknown()),
  change_reason: z.string(),
  created_at: z.string(),
});

type Detail = z.infer<typeof detailSchema>;

const DETAIL_SELECT: string = `
  id, type, cause_effect_direction, cause, effect, comparison_mode, subject_a, subject_b,
  comparison_axes, expected_similarities, expected_differences, prompt, answer, accepted_answers, explanation, hint, misconception,
  importance, estimated_difficulty, ai_confidence, validation_status,
  validation_issues, source_page_start, source_page_end, source_excerpt,
  source_chunk_ids, grounding_status, grounding_flags, grounding_checked_at,
  grounding_version, schema_version, generation_provenance, status, user_edited, is_regeneration_candidate,
  generated_at, updated_at,
  knowledge_item:knowledge_items!learning_objects_knowledge_item_id_fkey(id, title),
  source_document:documents!learning_objects_source_document_id_fkey(filename)
`;

export function LearningObjectDetail({ objectId }: { objectId: string }) {
  const supabase = createClient();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [revisions, setRevisions] = useState<z.infer<typeof revisionSchema>[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptedAnswers, setAcceptedAnswers] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const [objectResult, revisionResult] = await Promise.all([
        supabase.from("learning_objects").select(DETAIL_SELECT).eq("id", objectId).maybeSingle(),
        supabase.from("learning_object_revisions").select("id, previous_data, change_reason, created_at").eq("learning_object_id", objectId).order("created_at", { ascending: false }).limit(20),
      ]);
      if (objectResult.error) throw new Error(`問題を取得できませんでした: ${objectResult.error.message}`);
      if (!objectResult.data) throw new Error("問題が見つかりません");
      if (revisionResult.error) throw new Error(`更新履歴を取得できませんでした: ${revisionResult.error.message}`);
      const parsed = detailSchema.safeParse(objectResult.data as unknown);
      const parsedRevisions = z.array(revisionSchema).safeParse(revisionResult.data as unknown);
      if (!parsed.success || !parsedRevisions.success) throw new Error("問題詳細データの形式が不正です");
      setDetail(parsed.data);
      setAcceptedAnswers(parsed.data.accepted_answers.join("\n"));
      setRevisions(parsedRevisions.data);
      setError(null);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : "問題詳細を読み込めませんでした");
    } finally {
      setLoading(false);
    }
  }, [objectId, supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function save() {
    if (!detail) return;
    setBusy(true);
    try {
      await editLearningObject({
        objectId: detail.id,
        type: detail.type,
        direction: detail.cause_effect_direction,
        cause: detail.cause,
        effect: detail.effect,
        comparisonMode: detail.comparison_mode,
        subjectA: detail.subject_a,
        subjectB: detail.subject_b,
        comparisonAxes: detail.comparison_axes,
        expectedSimilarities: detail.expected_similarities,
        expectedDifferences: detail.expected_differences,
        prompt: detail.prompt,
        answer: detail.answer,
        acceptedAnswers: acceptedAnswers.split("\n").map((value) => value.trim()).filter(Boolean),
        explanation: detail.explanation,
        hint: detail.hint,
        misconception: detail.misconception,
        importance: detail.importance,
        status: detail.status === "deleted" ? "needs_review" : detail.status,
      });
      await load();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : "保存に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "approve" | "hide" | "delete") {
    if (!detail) return;
    if (action === "delete" && !window.confirm("この問題を削除しますか？")) return;
    setBusy(true);
    try {
      await actOnLearningObjects([detail.id], action);
      await load();
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : "操作に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(scope: Exclude<z.infer<typeof regenerationScopeSchema>, "knowledge_item">) {
    if (!detail) return;
    setBusy(true);
    try {
      const ids = await regenerateLearningObject({ target: "object", objectId: detail.id, scope });
      if (ids[0]) window.location.assign(`/questions/${ids[0]}`);
    } catch (regenerationError: unknown) {
      setError(regenerationError instanceof Error ? regenerationError.message : "再生成に失敗しました");
    } finally {
      setBusy(false);
    }
  }

  async function openSource() {
    if (!detail) return;
    try {
      await openLearningObjectSource(detail.id);
    } catch (sourceError: unknown) {
      setError(sourceError instanceof Error ? sourceError.message : "PDFを開けませんでした");
    }
  }

  async function revalidate() {
    if (!detail) return;
    setBusy(true);
    try {
      await revalidateLearningObjectGrounding(detail.id);
      await load();
    } catch (groundingError: unknown) {
      setError(groundingError instanceof Error ? groundingError.message : "根拠を再検証できませんでした");
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) return <SetupNotice />;
  if (loading) return <div className="panel grid min-h-72 place-items-center"><LoaderCircle className="animate-spin" size={20} /></div>;
  if (!detail) return <div className="panel p-6"><p role="alert" className="text-sm text-red-700">{error ?? "問題が見つかりません"}</p></div>;

  return (
    <div className="space-y-5">
      <Link className="button-ghost min-h-9 px-3 py-1 text-xs" href="/questions"><ArrowLeft size={15} />問題一覧へ</Link>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800" role="alert">{error}</div>}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge>{detail.type === "atomic_qa" ? "Atomic Q&A" : detail.type === "cloze" ? "Cloze" : detail.type === "cause_effect" ? "Cause/Effect" : "Compare/Contrast"}</Badge>
              <Badge>{detail.status}</Badge>
              <Badge>{detail.validation_status}</Badge>
              <Badge>{groundingStatusLabel(detail.grounding_status)}</Badge>
              {detail.is_regeneration_candidate && <Badge>再生成候補</Badge>}
              {detail.user_edited && <Badge>編集済み</Badge>}
            </div>
            <p className="mt-3 text-xs text-[var(--muted)]">{detail.knowledge_item.title} · confidence {Math.round(detail.ai_confidence * 100)}% · difficulty {Math.round(detail.estimated_difficulty * 100)}%</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void act("approve")}><Check size={14} />承認</button>
            <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} onClick={() => void act("hide")}><EyeOff size={14} />非公開</button>
            <button className="icon-button" type="button" disabled={busy} aria-label="問題を削除" onClick={() => void act("delete")}><Trash2 size={15} /></button>
          </div>
        </div>
      </section>

      <LearningObjectFeedback objectId={detail.id} sourceContext="question_detail" />

      <MedicalTaxonomyBadges knowledgeItemId={detail.knowledge_item.id} />

      <details className="panel p-5 sm:p-6">
        <summary className="cursor-pointer text-sm font-semibold">生成情報</summary>
        <dl className="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2">
          <GenerationInfo label="問題形式" value={learningObjectTypeLabel(detail.type)} />
          <GenerationInfo label="生成日時" value={new Date(detail.generated_at).toLocaleString("ja-JP")} />
          <GenerationInfo label="Provider／Model" value={providerModelLabel(detail.generation_provenance)} />
          <GenerationInfo label="Prompt version" value={detail.generation_provenance.promptVersion} />
          <GenerationInfo label="Router version" value={detail.generation_provenance.routerVersion ?? "未使用"} />
          <GenerationInfo label="Schema version" value={detail.schema_version} />
          <GenerationInfo label="Grounding version" value={`v${detail.grounding_version}`} />
        </dl>
      </details>

      <form className="panel space-y-5 p-5 sm:p-6" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="grid gap-4 sm:grid-cols-3">
          <FieldSelect label="形式" value={detail.type} onChange={(value) => { const type = learningObjectTypeSchema.parse(value); setDetail({ ...detail, type, cause_effect_direction: type === "cause_effect" ? detail.cause_effect_direction ?? "cause_to_effect" : null, cause: type === "cause_effect" ? detail.cause : null, effect: type === "cause_effect" ? detail.effect : null, comparison_mode: type === "compare_contrast" ? detail.comparison_mode ?? "differences_only" : null, subject_a: type === "compare_contrast" ? detail.subject_a : null, subject_b: type === "compare_contrast" ? detail.subject_b : null, comparison_axes: type === "compare_contrast" ? detail.comparison_axes : [], expected_similarities: type === "compare_contrast" ? detail.expected_similarities : [], expected_differences: type === "compare_contrast" ? detail.expected_differences : [] }); }} options={[{ value: "atomic_qa", label: "Atomic Q&A" }, { value: "cloze", label: "Cloze" }, { value: "cause_effect", label: "Cause/Effect" }, { value: "compare_contrast", label: "Compare/Contrast" }]} />
          <FieldSelect label="重要度" value={detail.importance} onChange={(value) => setDetail({ ...detail, importance: knowledgeImportanceSchema.parse(value) })} options={["essential", "important", "standard", "advanced", "excluded"].map((value) => ({ value, label: value }))} />
          <FieldSelect label="状態" value={detail.status === "deleted" ? "needs_review" : detail.status} onChange={(value) => setDetail({ ...detail, status: learningObjectStatusSchema.parse(value) })} options={["draft", "needs_review", "approved", "hidden"].map((value) => ({ value, label: value }))} />
        </div>
        {detail.type === "cause_effect" && <div className="grid gap-4 rounded-xl border border-[var(--line)] p-4 sm:grid-cols-3"><FieldSelect label="出題方向" value={detail.cause_effect_direction ?? "cause_to_effect"} onChange={(value) => setDetail({ ...detail, cause_effect_direction: causeEffectDirectionSchema.parse(value) })} options={[{ value: "cause_to_effect", label: "原因 → 結果" }, { value: "effect_to_cause", label: "結果 → 原因" }]} /><Field label="原因" value={detail.cause ?? ""} onChange={(value) => setDetail({ ...detail, cause: value || null })} /><Field label="結果" value={detail.effect ?? ""} onChange={(value) => setDetail({ ...detail, effect: value || null })} /></div>}
        {detail.type === "compare_contrast" && <CompareContrastEditor detail={detail} onChange={setDetail} />}
        <Field label={detail.type === "cloze" ? "問題文（空欄は{{blank}}）" : "問題文"} value={detail.prompt} onChange={(value) => setDetail({ ...detail, prompt: value })} multiline />
        <Field label="答え" value={detail.answer} onChange={(value) => setDetail({ ...detail, answer: value })} />
        <Field label="許容解答（1行1件）" value={acceptedAnswers} onChange={setAcceptedAnswers} multiline />
        <Field label="解説" value={detail.explanation} onChange={(value) => setDetail({ ...detail, explanation: value })} multiline />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ヒント" value={detail.hint ?? ""} onChange={(value) => setDetail({ ...detail, hint: value || null })} multiline />
          <Field label="よくある誤解" value={detail.misconception ?? ""} onChange={(value) => setDetail({ ...detail, misconception: value || null })} multiline />
        </div>
        <p className="text-[11px] leading-5 text-[var(--muted)]">編集するとuserEditedがtrueになり、状態は要確認へ戻ります。AIの再処理はこの内容を上書きしません。</p>
        <button className="button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" size={16} /> : <Save size={16} />}編集内容を保存</button>
      </form>

      <section className="panel p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <FileText className="mt-0.5 text-[var(--accent-deep)]" size={18} />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">元PDF根拠</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">{detail.source_document.filename} · p.{detail.source_page_start === detail.source_page_end ? detail.source_page_start : `${detail.source_page_start}–${detail.source_page_end}`} · {detail.source_chunk_ids.length} chunks</p>
            <blockquote className="mt-4 border-l-2 border-[var(--accent)] pl-4 text-sm leading-7">{detail.source_excerpt}</blockquote>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="button-secondary text-xs" type="button" onClick={() => void openSource()}><ExternalLink size={14} />該当ページを開く（5分間有効）</button>
              <button className="button-secondary text-xs" type="button" disabled={busy} onClick={() => void revalidate()}><ShieldCheck size={14} />根拠を再検証</button>
            </div>
            <p className="mt-3 text-xs leading-5 text-[var(--muted)]">{groundingStatusLabel(detail.grounding_status)}{detail.grounding_checked_at ? ` · 最終検証 ${new Date(detail.grounding_checked_at).toLocaleString("ja-JP")}` : " · 未検証"}</p>
            {detail.grounding_flags.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs leading-5 text-amber-900">{detail.grounding_flags.map((flag) => <li key={flag}>{groundingQualityFlagLabel(flag)}</li>)}</ul>}
          </div>
        </div>
      </section>

      {detail.validation_issues.length > 0 && <section className="rounded-xl border border-amber-200 bg-amber-50 p-5"><h2 className="text-sm font-semibold text-amber-900">品質検証結果</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-5 text-amber-900">{detail.validation_issues.map((issue) => <li key={issue}>{issue}</li>)}</ul></section>}

      <section className="panel p-5 sm:p-6">
        <h2 className="font-semibold">再生成</h2>
        <p className="mt-1 text-xs leading-5 text-[var(--muted)]">既存問題は変更せず、新しい要確認候補として保存します。</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {regenerationOptions.map((option) => <button className="button-secondary min-h-9 px-3 py-1 text-xs" type="button" disabled={busy} key={option.value} onClick={() => void regenerate(option.value)}><RotateCcw size={14} />{option.label}</button>)}
        </div>
      </section>

      <section className="panel p-5 sm:p-6">
        <h2 className="font-semibold">更新履歴</h2>
        {revisions.length === 0 ? <p className="mt-3 text-xs text-[var(--muted)]">編集前履歴はまだありません。</p> : <div className="mt-4 space-y-2">{revisions.map((revision) => <details className="rounded-xl border border-[var(--line)] p-3" key={revision.id}><summary className="cursor-pointer text-xs font-semibold">{new Date(revision.created_at).toLocaleString("ja-JP")} · {revision.change_reason}</summary><pre className="mt-3 overflow-auto whitespace-pre-wrap text-[10px] leading-5 text-[var(--muted)]">{JSON.stringify(revision.previous_data, null, 2)}</pre></details>)}</div>}
      </section>
    </div>
  );
}

const regenerationOptions = [
  { value: "full", label: "全体を再生成" },
  { value: "force_atomic_qa", label: "Atomic Q&A" },
  { value: "force_cloze", label: "Cloze" },
  { value: "force_cause_effect", label: "Cause/Effect" },
  { value: "force_compare_contrast", label: "Compare/Contrast" },
  { value: "prompt_only", label: "問題文だけ改善" },
  { value: "explanation_only", label: "解説だけ改善" },
] as const;

const comparisonAxisOptions = comparisonAxisSchema.options.map((axis) => ({ value: axis, label: axis }));

function CompareContrastEditor({ detail, onChange }: { detail: Detail; onChange: (detail: Detail) => void }) {
  const mode = detail.comparison_mode ?? "differences_only";
  const firstAxis = detail.comparison_axes[0] ?? "mechanism";
  function toggleAxis(axis: ComparisonAxis) {
    const included = detail.comparison_axes.includes(axis);
    if (included && detail.comparison_axes.length <= 2) return;
    if (!included && detail.comparison_axes.length >= 4) return;
    const axes = included ? detail.comparison_axes.filter((value) => value !== axis) : [...detail.comparison_axes, axis];
    onChange({
      ...detail,
      comparison_axes: axes,
      expected_similarities: detail.expected_similarities.filter((point) => axes.includes(point.axis)),
      expected_differences: detail.expected_differences.filter((point) => axes.includes(point.axis)),
    });
  }
  return <section className="space-y-4 rounded-xl border border-[var(--line)] p-4"><div className="grid gap-4 sm:grid-cols-3"><FieldSelect label="比較mode" value={mode} onChange={(value) => { const comparisonMode = comparisonModeSchema.parse(value); onChange({ ...detail, comparison_mode: comparisonMode, expected_similarities: comparisonMode === "similarities_and_differences" ? detail.expected_similarities : [] }); }} options={[{ value: "similarities_and_differences", label: "類似点と相違点" }, { value: "differences_only", label: "相違点のみ" }, { value: "choose_distinguishing_feature", label: "識別点を選ぶ" }]} /><Field label="比較対象A" value={detail.subject_a ?? ""} onChange={(value) => onChange({ ...detail, subject_a: value || null })} /><Field label="比較対象B" value={detail.subject_b ?? ""} onChange={(value) => onChange({ ...detail, subject_b: value || null })} /></div><fieldset><legend className="form-label">比較軸（2〜4件）</legend><div className="mt-2 flex flex-wrap gap-2">{comparisonAxisSchema.options.map((axis) => <label className="flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-xs" key={axis}><input type="checkbox" checked={detail.comparison_axes.includes(axis)} onChange={() => toggleAxis(axis)} />{axis}</label>)}</div></fieldset>{mode === "similarities_and_differences" && <div className="space-y-3"><div className="flex items-center justify-between"><p className="form-label">共通点</p><button className="button-secondary min-h-8 px-2 py-1 text-xs" type="button" disabled={detail.expected_similarities.length + detail.expected_differences.length >= 4} onClick={() => onChange({ ...detail, expected_similarities: [...detail.expected_similarities, { axis: firstAxis, sharedFeature: "" }] })}>追加</button></div>{detail.expected_similarities.map((point, index) => <div className="grid gap-3 rounded-lg bg-[var(--paper-deep)] p-3 sm:grid-cols-[10rem_1fr_auto]" key={`similarity-${index}`}><FieldSelect label="軸" value={point.axis} onChange={(value) => onChange({ ...detail, expected_similarities: detail.expected_similarities.map((item, itemIndex) => itemIndex === index ? { ...item, axis: comparisonAxisSchema.parse(value) } : item) })} options={comparisonAxisOptions.filter((option) => detail.comparison_axes.includes(option.value))} /><Field label="両対象の共通点" value={point.sharedFeature} onChange={(value) => onChange({ ...detail, expected_similarities: detail.expected_similarities.map((item, itemIndex) => itemIndex === index ? { ...item, sharedFeature: value } : item) })} /><button className="button-ghost self-end text-xs" type="button" onClick={() => onChange({ ...detail, expected_similarities: detail.expected_similarities.filter((_, itemIndex) => itemIndex !== index) })}>削除</button></div>)}</div>}<div className="space-y-3"><div className="flex items-center justify-between"><p className="form-label">相違点</p><button className="button-secondary min-h-8 px-2 py-1 text-xs" type="button" disabled={detail.expected_similarities.length + detail.expected_differences.length >= 4} onClick={() => onChange({ ...detail, expected_differences: [...detail.expected_differences, { axis: firstAxis, subjectAFeature: "", subjectBFeature: "" }] })}>追加</button></div>{detail.expected_differences.map((point, index) => <div className="space-y-3 rounded-lg bg-[var(--paper-deep)] p-3" key={`difference-${index}`}><div className="flex items-end gap-3"><div className="w-40"><FieldSelect label="軸" value={point.axis} onChange={(value) => onChange({ ...detail, expected_differences: detail.expected_differences.map((item, itemIndex) => itemIndex === index ? { ...item, axis: comparisonAxisSchema.parse(value) } : item) })} options={comparisonAxisOptions.filter((option) => detail.comparison_axes.includes(option.value))} /></div><button className="button-ghost text-xs" type="button" onClick={() => onChange({ ...detail, expected_differences: detail.expected_differences.filter((_, itemIndex) => itemIndex !== index) })}>削除</button></div><div className="grid gap-3 sm:grid-cols-2"><Field label={detail.subject_a || "対象A"} value={point.subjectAFeature} onChange={(value) => onChange({ ...detail, expected_differences: detail.expected_differences.map((item, itemIndex) => itemIndex === index ? { ...item, subjectAFeature: value } : item) })} /><Field label={detail.subject_b || "対象B"} value={point.subjectBFeature} onChange={(value) => onChange({ ...detail, expected_differences: detail.expected_differences.map((item, itemIndex) => itemIndex === index ? { ...item, subjectBFeature: value } : item) })} /></div></div>)}</div><p className="text-[11px] text-[var(--muted)]">保存後はGroundingを再検証し、再承認が必要です。モバイルでは各軸を縦並びで表示します。</p></section>;
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-[var(--paper-deep)] px-2.5 py-1 text-[10px] font-semibold">{children}</span>;
}

function GenerationInfo({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[var(--muted)]">{label}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>;
}

function learningObjectTypeLabel(type: Detail["type"]): string {
  return type === "atomic_qa" ? "Atomic Q&A" : type === "cloze" ? "Cloze" : type === "cause_effect" ? "Cause/Effect" : "Compare/Contrast";
}

function providerModelLabel(provenance: Detail["generation_provenance"]): string {
  return isGenerationVersionSnapshot(provenance)
    ? `${provenance.provider}／${provenance.model}`
    : `${provenance.providerId}／${provenance.modelId}`;
}

function Field({ label, value, onChange, multiline = false }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean }) {
  return <label className="block space-y-1.5"><span className="form-label">{label}</span>{multiline ? <textarea className="form-input min-h-28 resize-y" value={value} onChange={(event) => onChange(event.target.value)} required /> : <input className="form-input" value={value} onChange={(event) => onChange(event.target.value)} required />}</label>;
}

function FieldSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[] }) {
  return <label className="block space-y-1.5"><span className="form-label">{label}</span><select className="form-input" value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}
