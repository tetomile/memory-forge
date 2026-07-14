"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, FileUp, LoaderCircle, Play, RefreshCw, Sparkles } from "lucide-react";
import { z } from "zod";
import { CourseStudyProfileOnboarding } from "@/components/course-profile/CourseStudyProfileOnboarding";
import { activationStatusSchema, onboardingPlanSchema, onboardingStateSchema, onboardingStepCopy, type OnboardingSelectedPath } from "@/features/onboarding/schema";
import { SAMPLE_COURSE_PUBLIC_TEMPLATE_PATH } from "@/features/onboarding/sample-course";

const snapshotSchema = z.object({ state: onboardingStateSchema.nullable(), activation: activationStatusSchema, plan: onboardingPlanSchema });
const mutationSchema = z.object({ state: onboardingStateSchema, snapshot: snapshotSchema });
const sampleResponseSchema = z.object({ courseId: z.uuid(), documentId: z.uuid(), created: z.boolean(), snapshot: snapshotSchema });
const errorSchema = z.object({ error: z.string() });
type Snapshot = z.infer<typeof snapshotSchema>;

const milestoneLabels = [
  ["courseConfigured", "教材を用意"],
  ["documentUploaded", "PDFを追加"],
  ["documentProcessed", "PDFを処理"],
  ["approvedGroundedCount", "根拠付き問題を10件"],
  ["recallAttemptCount", "想起を5回"],
] as const;

export function ActivationOnboarding() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/onboarding", { cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      const parsed = snapshotSchema.safeParse(body);
      if (!response.ok || !parsed.success) throw new Error(errorSchema.safeParse(body).data?.error ?? "オンボーディングを読み込めませんでした");
      setSnapshot(parsed.data);
      setError(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "通信を確認して再試行してください");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function updateState(action: "start" | "select_path" | "dismiss" | "resume", selectedPath?: OnboardingSelectedPath) {
    if (!snapshot || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const response = await fetch("/api/onboarding", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, selectedPath: selectedPath ?? snapshot.state?.selectedPath ?? null, lastStep: action === "select_path" ? (selectedPath === "sample_course" ? "course_ready" : "profile_setup") : snapshot.plan.currentStep }),
      });
      const body: unknown = await response.json().catch(() => null);
      const parsed = mutationSchema.safeParse(body);
      if (!response.ok || !parsed.success) throw new Error(errorSchema.safeParse(body).data?.error ?? "オンボーディング状態を保存できませんでした");
      setSnapshot(parsed.data.snapshot);
      setNotice(action === "dismiss" ? "いつでもDashboardから再開できます。" : action === "resume" ? "前回の続きから再開しました。" : null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "通信を確認して再試行してください");
    } finally { setBusy(false); }
  }

  async function createSampleCourse() {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const templateResponse = await fetch(SAMPLE_COURSE_PUBLIC_TEMPLATE_PATH, { cache: "force-cache" });
      if (!templateResponse.ok) throw new Error("サンプルPDFを読み込めませんでした。通信を確認して再試行してください");
      const bytes = new Uint8Array(await templateResponse.arrayBuffer());
      const response = await fetch("/api/onboarding/sample-course", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ pdfBase64: bytesToBase64(bytes) }),
      });
      const body: unknown = await response.json().catch(() => null);
      const parsed = sampleResponseSchema.safeParse(body);
      if (!response.ok || !parsed.success) throw new Error(errorSchema.safeParse(body).data?.error ?? "サンプル教材を作成できませんでした");
      setSnapshot(parsed.data.snapshot);
      setNotice(parsed.data.created ? "準備済みデモ教材をあなた専用の非公開教材として用意しました。" : "すでに作成済みのデモ教材を再開します。");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "通信を確認して再試行してください");
    } finally { setBusy(false); }
  }

  if (loading && !snapshot) return <section className="panel flex items-center gap-3 p-6 text-sm text-[var(--muted)]" aria-live="polite"><LoaderCircle className="animate-spin" size={18} /> 学習の準備を確認しています</section>;
  if (!snapshot) return <section className="panel p-6" role="alert"><p className="text-sm text-red-700">{error ?? "オンボーディングを読み込めませんでした"}</p><button className="button-secondary mt-4" type="button" onClick={() => void load()}><RefreshCw size={15} /> 再試行</button></section>;
  const { activation, plan, state } = snapshot;
  const dismissed = Boolean(state?.dismissedAt) && !activation.activated;

  return <div className="space-y-5">
    {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error}</p> : null}
    {notice ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800" role="status">{notice}</p> : null}
    <section className="panel p-5 sm:p-7" aria-labelledby="onboarding-status-title">
      <p className="eyebrow">First learning set</p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4"><div><h2 id="onboarding-status-title" className="text-2xl font-semibold tracking-[-.04em]">{plan.title}</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">{plan.description}</p></div><span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">目安 {plan.estimatedMinutes}分</span></div>
      <div className="mt-5"><div className="flex justify-between text-xs text-[var(--muted)]"><span>Activation進捗</span><span>{plan.progressPercent}%</span></div><progress className="mt-2 h-2 w-full accent-[var(--accent)]" value={plan.progressPercent} max={100}>{plan.progressPercent}%</progress></div>
      {dismissed ? <div className="mt-5 flex flex-wrap gap-3"><button className="button-primary" type="button" disabled={busy} onClick={() => void updateState("resume")}>{busy ? <LoaderCircle className="animate-spin" size={16} /> : <Play size={16} />} 前回の続きから再開</button><Link className="button-secondary" href="/dashboard">Dashboardへ戻る</Link></div> : <div className="mt-5 flex flex-wrap gap-3"><PrimaryLink href={plan.primaryAction.href} label={plan.primaryAction.label} /><button className="button-secondary" type="button" disabled={busy} onClick={() => void updateState("dismiss")}>後で続ける</button><Link className="button-secondary" href="/dashboard">Dashboardへ戻る</Link></div>}
    </section>

    <section className="panel p-5" aria-labelledby="activation-progress-title"><h2 id="activation-progress-title" className="text-lg font-semibold">完了状況</h2><ol className="mt-4 grid gap-3 sm:grid-cols-2" aria-label="Activation条件の進捗">{milestoneLabels.map(([key, label]) => {
      const complete = key === "approvedGroundedCount" ? activation.approvedGroundedCount >= 10 : key === "recallAttemptCount" ? activation.recallAttemptCount >= 5 : activation[key];
      const detail = key === "approvedGroundedCount" ? `${activation.approvedGroundedCount}/10件` : key === "recallAttemptCount" ? `${activation.recallAttemptCount}/5回` : complete ? "完了" : "未完了";
      return <li key={key} className="flex items-center gap-2 text-sm">{complete ? <CheckCircle2 className="shrink-0 text-emerald-600" size={18} aria-hidden="true" /> : <Circle className="shrink-0 text-[var(--faint)]" size={18} aria-hidden="true" />}<span>{label}<span className="ml-2 text-[var(--muted)]">{detail}</span></span></li>;
    })}</ol></section>

    {!activation.activated && !state?.selectedPath ? <section className="panel p-5 sm:p-7" id="paths" aria-labelledby="path-title"><p className="eyebrow">Choose a path</p><h2 id="path-title" className="mt-2 text-xl font-semibold">始め方を選ぶ</h2><div className="mt-5 grid gap-4 md:grid-cols-2"><button className="rounded-2xl border border-[var(--line)] p-5 text-left transition hover:bg-[var(--paper-deep)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" type="button" disabled={busy} onClick={() => void updateState("select_path", "own_document")}><FileUp className="text-[var(--accent)]" aria-hidden="true" size={22}/><h3 className="mt-3 font-semibold">自分のPDFで始める</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">PDFを非公開Storageへ保存し、実際の抽出・問題確認・学習を行います。</p></button><button className="rounded-2xl border border-[var(--line)] p-5 text-left transition hover:bg-[var(--paper-deep)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]" type="button" disabled={busy} onClick={() => void updateState("select_path", "sample_course")}><Sparkles className="text-[var(--accent)]" aria-hidden="true" size={22}/><h3 className="mt-3 font-semibold">サンプル教材で試す</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">新規作成した、準備済みの教育用デモ教材をあなた専用に用意します。</p></button></div></section> : null}

    {state?.selectedPath === "sample_course" && !state.sampleCourseId && !activation.activated ? <section className="panel p-5" id="sample" aria-labelledby="sample-title"><h2 id="sample-title" className="text-xl font-semibold">準備済みデモ教材を用意する</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">循環生理の基礎（3ページ・13問）。これは教育用デモであり、診断・処方・治療判断には使用しません。AI生成やPDF抽出を今行うものではありません。</p><button className="button-primary mt-5" type="button" disabled={busy} onClick={() => void createSampleCourse()}>{busy ? <><LoaderCircle className="animate-spin" size={16} /> 用意しています</> : <><Sparkles size={16} /> デモ教材を用意する</>}</button></section> : null}

    {state?.selectedPath === "own_document" && plan.currentStep === "profile_setup" ? <section className="panel p-5" id="profile"><h2 className="text-xl font-semibold">自分のPDFで学習を始める</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">まずPDFを追加してください。追加後は既存の学習プロファイル画面で、学習目的・試験日・1日の学習時間を保存できます。</p><Link className="button-primary mt-5" href="/upload"><FileUp size={16} /> PDFを追加する</Link></section> : null}
    {state?.selectedPath === "own_document" && plan.currentStep === "course_ready" ? <section id="profile"><CourseStudyProfileOnboarding /></section> : null}

    <details className="panel p-5"><summary className="cursor-pointer font-semibold">全ステップを見る</summary><ol className="mt-4 grid gap-2 text-sm" aria-label="オンボーディングの全ステップ">{Object.entries(onboardingStepCopy).map(([step, copy]) => <li key={step} className="flex items-center gap-2" aria-current={plan.currentStep === step ? "step" : undefined}>{plan.completedSteps.includes(step as keyof typeof onboardingStepCopy) ? <CheckCircle2 size={16} className="text-emerald-600" aria-hidden="true" /> : <Circle size={16} className="text-[var(--faint)]" aria-hidden="true" />}<span className={plan.currentStep === step ? "font-semibold" : "text-[var(--muted)]"}>{copy.label}</span></li>)}</ol></details>
  </div>;
}

function PrimaryLink({ href, label }: { href: string; label: string }) {
  if (href.startsWith("/onboarding#")) return <a className="button-primary" href={href}>{label}</a>;
  return <Link className="button-primary" href={href}>{label}</Link>;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  return window.btoa(binary);
}
