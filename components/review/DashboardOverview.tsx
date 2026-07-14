"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BookOpen, CheckCircle2, Clock3, FileUp, Play, RefreshCw, RotateCcw, Settings2, TriangleAlert } from "lucide-react";
import { z } from "zod";
import { actionableDashboardSchema, dashboardPlanStatusCopy, type ActionableDashboard } from "@/features/dashboard/schema";
import { dailyPrescriptionReasonLabel } from "@/features/prescription/schema";
import { productEventIdempotencyKey } from "@/features/product-events/schema";
import { trackClientProductEventBestEffort } from "@/lib/product-events/client";
import { DashboardOnboardingCard } from "@/components/onboarding/DashboardOnboardingCard";
import { MEDICAL_TAXONOMY_VERSION } from "@/features/medical-taxonomy/definitions";
import { medicalTaxonomyTermSchema } from "@/features/medical-taxonomy/schema";

const errorSchema = z.object({ error: z.string() });

export function DashboardOverview() {
  const router = useRouter();
  const [data, setData] = useState<ActionableDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (courseId: string | null = null) => {
    setLoading(true);
    try {
      const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : "";
      const response = await fetch(`/api/study/dashboard${query}`);
      const body: unknown = await response.json().catch(() => null);
      const parsed = actionableDashboardSchema.safeParse(body);
      if (!response.ok || !parsed.success) throw new Error("学習ダッシュボードを取得できませんでした");
      setData(parsed.data);
      setError(null);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "学習ダッシュボードを取得できませんでした");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createPlan(courseId: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/study/prescriptions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId }) });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "今日の計画を作成できませんでした");
      await load(courseId);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "今日の計画を作成できませんでした");
    } finally { setBusy(false); }
  }

  async function startPrescription(prescriptionId: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/study/prescriptions/${prescriptionId}/start`, { method: "POST" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(errorSchema.safeParse(body).data?.error ?? "学習を開始できませんでした");
      router.push("/review");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "学習を開始できませんでした");
    } finally { setBusy(false); }
  }

  if (loading && !data) return <section className="panel p-6 text-sm text-[var(--muted)]" aria-live="polite">学習状況を読み込んでいます…</section>;
  if (error && !data) return <section className="panel p-6" role="alert"><p className="text-sm text-red-700">{error}</p><button className="button-secondary mt-4" onClick={() => void load(null)}><RefreshCw size={15} /> 再試行</button></section>;
  if (!data) return null;
  const selectedCourse = data.courses.find((course) => course.id === data.selectedCourseId) ?? null;

  return <div className="space-y-6">
    {error ? <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error}</div> : null}
    <PrimaryAction data={data} busy={busy} onCreatePlan={createPlan} onStartPrescription={startPrescription} onResume={() => router.push("/review")} />
    <DashboardOnboardingCard />
    {selectedCourse ? <MedicalTaxonomySummaryCard courseId={selectedCourse.id} /> : null}

    {data.courses.length > 0 ? <section className="panel p-5 sm:p-6" aria-labelledby="course-switcher-title">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="eyebrow">Active courses</p><h2 id="course-switcher-title" className="mt-1 text-xl font-semibold">教材ごとの優先順位</h2></div>{data.courses.length > 1 ? <p className="text-xs text-[var(--muted)]">進行中セッション、期限超過、負荷、試験日、重要な未学習項目の順で提案します。</p> : null}</div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {data.courses.map((course) => <button key={course.id} type="button" onClick={() => { trackClientProductEventBestEffort({ eventName: "dashboard_course_selected", eventVersion: 1, routeKey: "dashboard", entityIds: { courseId: course.id }, idempotencyKey: productEventIdempotencyKey("dashboard_course_selected", `${course.id}:${new Date().toISOString().slice(0, 10)}`), properties: {} }); void load(course.id); }} className={`rounded-xl border p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${course.id === data.selectedCourseId ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--line)] hover:bg-[var(--paper-deep)]"}`} aria-pressed={course.id === data.selectedCourseId}>
          <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{course.title}</p><p className="mt-1 text-xs text-[var(--muted)]">{course.subject || "科目未設定"}</p></div>{course.isRecommended ? <span className="rounded-full bg-[var(--accent)] px-2 py-1 text-[10px] font-semibold text-white">おすすめ</span> : null}</div>
          <p className="mt-3 text-xs text-[var(--muted)]">期限超過 {course.overdueCount}問 · 今日 {course.dueCount}問 · 新規 {course.newCount}問 · {course.estimatedMinutes === null ? "計画未作成" : `見込み ${course.estimatedMinutes}分`}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">{course.examDate ? `試験まで ${course.daysUntilExam ?? "—"}日` : "試験日未設定"}{course.planStatus ? ` · ${dashboardPlanStatusCopy[course.planStatus].label}` : " · 計画未作成"}</p>
        </button>)}
      </div>
    </section> : null}

    {selectedCourse && data.prescription ? <PlanSection data={data} busy={busy} onRecalculate={() => void createPlan(selectedCourse.id)} onStart={() => data.prescription?.id && void startPrescription(data.prescription.id)} /> : null}
    {selectedCourse && !data.prescription ? <EmptyPlan courseId={selectedCourse.id} onCreate={() => void createPlan(selectedCourse.id)} busy={busy} /> : null}
    {data.coverage.length > 0 ? <CoverageSection coverage={data.coverage} /> : selectedCourse ? <EmptyBlock title="章別の学習状況" description="Knowledge Item を作成すると、章ごとの未学習・復習予定・品質確認状況を表示します。" href="/knowledge" label="Knowledge Itemを確認" /> : null}
    {data.quality ? <QualitySection quality={data.quality} /> : null}
    <SessionsSection sessions={data.recentSessions} />
    {data.partialErrors.map((item) => <section key={item.block} className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert"><p>{item.message}</p><button className="button-secondary mt-3" onClick={() => void load(data.selectedCourseId)}><RefreshCw size={14} /> {item.block} を再試行</button></section>)}
  </div>;
}

const taxonomySummaryResponseSchema = z.object({
  taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION),
  terms: z.array(medicalTaxonomyTermSchema),
  summary: z.object({
    classifiedCount: z.number().int().nonnegative(), unclassifiedCount: z.number().int().nonnegative(),
    suggestedPendingCount: z.number().int().nonnegative(),
    organSystemCounts: z.record(z.string(), z.number().int().nonnegative()),
    knowledgeKindCounts: z.record(z.string(), z.number().int().nonnegative()),
  }).nullable(),
});

function MedicalTaxonomySummaryCard({ courseId }: { courseId: string }) {
  const [summary, setSummary] = useState<z.infer<typeof taxonomySummaryResponseSchema> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/medical-taxonomy?courseId=${encodeURIComponent(courseId)}`, { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() as Promise<unknown> : null)
      .then((value) => {
        const parsed = taxonomySummaryResponseSchema.safeParse(value);
        setSummary(parsed.success ? parsed.data : null);
      }).catch(() => setSummary(null));
    return () => controller.abort();
  }, [courseId]);
  if (!summary?.summary) return null;
  const labelByCode = new Map(summary.terms.map((term) => [term.code, term.labelJa]));
  const top = (counts: Record<string, number>) => Object.entries(counts).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 5);
  return <section className="panel p-5 sm:p-6" aria-labelledby="medical-taxonomy-summary-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="eyebrow">Medical taxonomy</p><h2 id="medical-taxonomy-summary-title" className="mt-1 text-xl font-semibold">医学分類の内訳</h2><p className="mt-1 text-xs text-[var(--muted)]">内容の分類状況です。習熟度や達成率ではありません。</p></div><Link className="button-secondary text-xs" href={`/knowledge?courseId=${courseId}`}>分類を確認</Link></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><Metric label="分類済み" value={summary.summary.classifiedCount} /><Metric label="未分類" value={summary.summary.unclassifiedCount} /><Metric label="提案の確認待ち" value={summary.summary.suggestedPendingCount} /></div><div className="mt-4 grid gap-4 md:grid-cols-2"><TaxonomyCountList title="臓器系統" rows={top(summary.summary.organSystemCounts)} labelByCode={labelByCode} /><TaxonomyCountList title="知識の種類" rows={top(summary.summary.knowledgeKindCounts)} labelByCode={labelByCode} /></div></section>;
}

function Metric({ label, value }: { label: string; value: number }) { return <div className="rounded-xl bg-[var(--paper-deep)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>; }
function TaxonomyCountList({ title, rows, labelByCode }: { title: string; rows: readonly [string, number][]; labelByCode: ReadonlyMap<string, string> }) { return <div className="rounded-xl border border-[var(--line)] p-3"><p className="text-xs font-semibold">{title}</p><div className="mt-2 flex flex-wrap gap-2">{rows.length ? rows.map(([code, count]) => <span className="rounded-full bg-[var(--paper-deep)] px-2.5 py-1 text-[10px]" key={code}>{labelByCode.get(code) ?? code} · {count}</span>) : <span className="text-xs text-[var(--muted)]">分類なし</span>}</div></div>; }

function PrimaryAction({ data, busy, onCreatePlan, onStartPrescription, onResume }: { data: ActionableDashboard; busy: boolean; onCreatePlan: (courseId: string) => Promise<void>; onStartPrescription: (id: string) => Promise<void>; onResume: () => void }) {
  const action = data.primaryAction;
  const button = action.kind === "resume" ? <button className="button-primary" onClick={onResume}><RotateCcw size={16} /> 再開する</button>
    : action.kind === "start_prescription" ? <button className="button-primary" disabled={busy} onClick={() => void onStartPrescription(action.prescriptionId)}><Play size={16} /> {busy ? "開始しています…" : "今日の学習を開始"}</button>
      : action.kind === "create_plan" ? <button className="button-primary" disabled={busy} onClick={() => void onCreatePlan(action.courseId)}><Clock3 size={16} /> {busy ? "計算しています…" : "今日の計画を作成"}</button>
        : action.kind === "approve_questions" ? <Link className="button-primary" href={`/questions?courseId=${action.courseId}&status=needs_review`}><CheckCircle2 size={16} /> 問題を確認する</Link>
          : action.kind === "view_materials" ? <Link className="button-primary" href="/materials"><Clock3 size={16} /> 処理状況を確認する</Link>
            : action.kind === "generate_questions" ? <Link className="button-primary" href={`/knowledge?courseId=${action.courseId}`}><BookOpen size={16} /> 作成を進める</Link>
          : <Link className="button-primary" href="/upload"><FileUp size={16} /> PDFを追加する</Link>;
  const course = data.courses.find((item) => item.id === data.selectedCourseId) ?? null;
  const plan = data.prescription;
  return <section className="panel border-[var(--accent)] p-6 sm:p-8" aria-labelledby="primary-action-title"><p className="eyebrow">Next best action</p><h1 id="primary-action-title" className="mt-2 text-2xl font-semibold tracking-[-.04em]">{action.title}</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">{action.description}</p>{course ? <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5"><p><span className="text-[var(--muted)]">見込み</span><br /><strong>{plan?.estimatedMinutes ?? course.estimatedMinutes ?? "—"}分</strong></p><p><span className="text-[var(--muted)]">復習 / 新規</span><br /><strong>{plan?.dueCount ?? course.dueCount}問 / {plan?.newCount ?? course.newCount}問</strong></p><p><span className="text-[var(--muted)]">期限超過</span><br /><strong>{plan?.overdueCount ?? course.overdueCount}問</strong></p><p><span className="text-[var(--muted)]">試験まで</span><br /><strong>{course.daysUntilExam === null ? "未設定" : `${course.daysUntilExam}日`}</strong></p><p><span className="text-[var(--muted)]">計画状態</span><br /><strong>{plan ? dashboardPlanStatusCopy[plan.planStatus].label : course.planStatus ? dashboardPlanStatusCopy[course.planStatus].label : "未作成"}</strong></p></div> : null}{plan ? <p className="mt-3 text-xs text-[var(--muted)]">優先テーマ: {plan.priorityTopics.map((topic) => topic.chapter).join("・") || "なし"} · 処方生成: {new Date(plan.generatedAt).toLocaleString("ja-JP")}</p> : null}<div className="mt-5 flex flex-wrap gap-3">{button}<Link className="button-secondary" href="/settings"><Settings2 size={16} /> 学習設定</Link><Link className="button-secondary" href="/upload"><FileUp size={16} /> PDFを追加</Link></div></section>;
}

function PlanSection({ data, busy, onRecalculate, onStart }: { data: ActionableDashboard; busy: boolean; onRecalculate: () => void; onStart: () => void }) {
  const plan = data.prescription;
  if (!plan) return null;
  const status = dashboardPlanStatusCopy[plan.planStatus];
  return <section className="panel p-5 sm:p-7" aria-labelledby="plan-title"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">Today&apos;s prescription</p><h2 id="plan-title" className="mt-2 text-2xl font-semibold">今日の学習計画</h2><p className="mt-1 text-sm text-[var(--muted)]">生成 {new Date(plan.generatedAt).toLocaleString("ja-JP")} · {plan.timezone}</p></div><span className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-soft)] px-3 py-2 text-sm font-semibold"><PlanIcon icon={status.icon} /> {status.label}</span></div>
    <p className="mt-3 text-sm text-[var(--muted)]">{status.description} {plan.examDate ? `試験まで${plan.daysUntilExam ?? "—"}日です。` : "試験日は未設定です。"}</p>
    <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><MetricLink label="期限超過" value={`${plan.overdueCount}問`} href={`/questions?courseId=${plan.courseId}&grounding=grounded`} /><MetricLink label="今日の復習" value={`${plan.dueCount}問`} href={`/questions?courseId=${plan.courseId}&grounding=grounded`} /><MetricLink label="新規導入" value={`${plan.newCount}問`} href={`/questions?courseId=${plan.courseId}&status=approved&grounding=grounded`} /><MetricLink label="持ち越し" value={`${plan.deferredDueCount}問`} href={`/questions?courseId=${plan.courseId}&status=approved&grounding=grounded`} /><MetricLink label="見込み時間" value={`${plan.estimatedMinutes} / ${plan.estimatedTotalAvailableMinutes}分`} href="#forecast" /></div>
    <div className="mt-5 grid gap-5 lg:grid-cols-2"><div className="rounded-xl bg-[var(--paper-deep)] p-4"><h3 className="font-semibold">優先テーマ</h3><div className="mt-3 flex flex-wrap gap-2">{plan.priorityTopics.length > 0 ? plan.priorityTopics.map((topic) => <Link key={topic.chapter} href={`/questions?chapter=${encodeURIComponent(topic.chapter)}&status=approved&grounding=grounded`} className="rounded-full bg-white px-3 py-1 text-xs underline-offset-2 hover:underline">{topic.chapter} · {topic.itemCount}問</Link>) : <p className="text-sm text-[var(--muted)]">現在の処方に選定されたテーマはありません。</p>}</div></div><div className="rounded-xl bg-[var(--paper-deep)] p-4"><h3 className="font-semibold">進捗</h3><p className="mt-2 text-sm text-[var(--muted)]">{plan.completedItemCount ?? 0} / {plan.items.length}問を完了（{Math.round((plan.completionRate ?? 0) * 100)}%）。</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-white"><div className="h-full bg-[var(--accent)]" style={{ width: `${Math.round((plan.completionRate ?? 0) * 100)}%` }} /></div></div></div>
    <Forecast plan={plan} />
    {plan.overload ? <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><div className="flex items-center gap-2 font-semibold"><TriangleAlert size={16} /> 負荷の調整案</div><p className="mt-2">{plan.overload.message}</p><p className="mt-1">追加の目安は{plan.overload.additionalMinutesSuggested}分です。設定は自動変更しません。</p><div className="mt-3 flex flex-wrap gap-3"><Link className="button-secondary" href="/settings"><Settings2 size={15} /> 学習時間を設定</Link><button className="button-secondary" disabled={busy} onClick={onRecalculate}><RefreshCw size={15} /> 現在の状態で再計算</button></div></div> : null}
    <details className="mt-5 rounded-xl border border-[var(--line)] p-4"><summary className="cursor-pointer font-semibold">この計画に含めた理由を確認</summary><ol className="mt-3 space-y-2 text-sm">{plan.items.map((item) => <li key={item.learningObjectId} className="rounded-lg bg-[var(--paper-deep)] p-3"><div className="flex justify-between gap-2"><span>{item.order}. {item.chapter}</span><span className="text-[var(--muted)]">約{item.estimatedSeconds}秒</span></div><p className="mt-1 text-xs text-[var(--muted)]">{item.reasonCodes.map((code) => dailyPrescriptionReasonLabel[code]).join("・")}</p></li>)}</ol></details>
    <div className="mt-5 flex flex-wrap gap-3"><button className="button-primary" disabled={busy || !plan.id || plan.items.length === 0} onClick={onStart}><Play size={16} /> 今日の学習を開始</button><button className="button-secondary" disabled={busy} onClick={onRecalculate}><RefreshCw size={16} /> 再計算</button></div>
  </section>;
}

function Forecast({ plan }: { plan: NonNullable<ActionableDashboard["prescription"]> }) { return <section id="forecast" className="mt-5" aria-labelledby="forecast-title"><div className="flex items-baseline justify-between gap-3"><h3 id="forecast-title" className="font-semibold">7日間の負荷予測</h3><p className="text-xs text-[var(--muted)]">今後の復習予定と新規学習量から算出した目安です。</p></div><div className="mt-3 grid gap-2 sm:grid-cols-7">{plan.sevenDayForecast.map((day) => { const delta = day.expectedTotalMinutes - plan.dailyStudyMinutes; const overloaded = delta > 0; return <article className={`rounded-xl border p-3 text-sm ${overloaded ? "border-amber-300 bg-amber-50" : "border-[var(--line)]"}`} key={day.date}><p className="font-semibold">{day.date.slice(5)}</p><p className="mt-2">{day.expectedTotalMinutes}分</p><p className="text-xs text-[var(--muted)]">復習 {day.dueReviewCount} · 新規 {day.expectedNewCount}</p><p className="mt-2 text-xs font-semibold">{overloaded ? `時間超過の見込み（+${delta}分）` : `利用可能時間内の見込み（${delta}分）`}</p></article>; })}</div></section>; }
function CoverageSection({ coverage }: { coverage: ActionableDashboard["coverage"] }) {
  return <section className="panel p-5 sm:p-7" aria-labelledby="coverage-title"><div><p className="eyebrow">Chapter coverage</p><h2 id="coverage-title" className="mt-2 text-2xl font-semibold">章別の学習状況</h2><p className="mt-1 text-sm text-[var(--muted)]">達成率や習熟度ではなく、未学習・復習予定・根拠確認の状態を表示します。</p></div><div className="mt-5 space-y-3 md:hidden">{coverage.map((row) => <article key={row.chapter} className="rounded-xl border border-[var(--line)] p-4"><p className="font-semibold">{row.chapter}</p><p className="mt-2 text-xs text-[var(--muted)]">未学習 {row.unlearnedCount} · 開始済み {row.startedCount} · 復習予定 {row.reviewScheduledCount} · 期限超過 {row.overdueCount}</p><p className="mt-1 text-xs text-[var(--muted)]">要確認 {row.needsReviewCount} · 根拠確認済み {row.groundedApprovedCount} · 問題なし {row.noLearningObjectCount}</p><p className="mt-1 text-xs text-[var(--muted)]">最近の Good/Easy {row.goodEasyCount} · Again {row.againCount}</p><ChapterLinks row={row} /></article>)}</div><table className="mt-5 hidden w-full text-left text-xs md:table"><thead className="text-[var(--muted)]"><tr><th className="p-2">章</th><th className="p-2">未学習</th><th className="p-2">開始済み</th><th className="p-2">復習予定</th><th className="p-2">期限超過</th><th className="p-2">要確認</th><th className="p-2">根拠確認済み</th><th className="p-2">問題なし</th><th className="p-2">Good/Easy · Again</th><th className="p-2">操作</th></tr></thead><tbody>{coverage.map((row) => <tr key={row.chapter} className="border-t border-[var(--line)]"><td className="p-2 font-semibold">{row.chapter}</td><td className="p-2">{row.unlearnedCount}</td><td className="p-2">{row.startedCount}</td><td className="p-2">{row.reviewScheduledCount}</td><td className="p-2">{row.overdueCount}</td><td className="p-2">{row.needsReviewCount}</td><td className="p-2">{row.groundedApprovedCount}</td><td className="p-2">{row.noLearningObjectCount}</td><td className="p-2">{row.goodEasyCount} · {row.againCount}</td><td className="p-2"><ChapterLinks row={row} /></td></tr>)}</tbody></table></section>;
}

function ChapterLinks({ row }: { row: ActionableDashboard["coverage"][number] }) { return <div className="mt-3 flex flex-wrap gap-3 text-xs"><Link href={`/review?courseId=${row.courseId}&chapter=${encodeURIComponent(row.chapter)}`} className="underline">学習</Link><Link href={`/questions?courseId=${row.courseId}&chapter=${encodeURIComponent(row.chapter)}`} className="underline">問題</Link><Link href={`/knowledge?courseId=${row.courseId}&chapter=${encodeURIComponent(row.chapter)}`} className="underline">知識</Link><Link href={`/questions?courseId=${row.courseId}&chapter=${encodeURIComponent(row.chapter)}&status=needs_review`} className="underline">確認</Link></div>; }
function QualitySection({ quality }: { quality: NonNullable<ActionableDashboard["quality"]> }) { const cards = [{ label: "根拠確認済み・承認済み", value: quality.approvedGroundedCount, query: "status=approved&grounding=grounded" }, { label: "確認が必要", value: quality.needsReviewCount, query: "status=needs_review" }, { label: "弱い根拠", value: quality.weakEvidenceCount, query: "grounding=weak_evidence" }, { label: "曖昧な解答", value: quality.ambiguousAnswerCount, query: "grounding=ambiguous_answer" }, { label: "ページ不一致", value: quality.pageMismatchCount, query: "grounding=page_mismatch" }, { label: "出典欠落", value: quality.missingSourceCount, query: "grounding=missing_source" }, { label: "重複候補", value: quality.duplicateCandidateCount, query: "grounding=duplicate_candidate" }, { label: "答え漏れ候補", value: quality.answerLeakCount, query: "grounding=answer_leak" }, { label: "誤り報告", value: quality.wrongFeedbackCount, query: "feedback=wrong" }, { label: "重複報告", value: quality.duplicateFeedbackCount, query: "feedback=duplicate" }, { label: "曖昧報告", value: quality.ambiguousFeedbackCount, query: "feedback=ambiguous" }, { label: "ユーザー報告", value: quality.userFeedbackCount, query: "status=needs_review" }, { label: "未承認", value: quality.unapprovedCount, query: "status=needs_review" }]; return <section className="panel p-5 sm:p-7" aria-labelledby="quality-title"><p className="eyebrow">Quality review</p><h2 id="quality-title" className="mt-2 text-2xl font-semibold">問題品質の確認</h2><p className="mt-1 text-sm text-[var(--muted)]">問題を自動で再追加・再承認しません。確認と修正は問題一覧で行います。</p><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{cards.map((card) => <Link key={card.label} href={`/questions?courseId=${quality.courseId}&${card.query}`} onClick={() => trackClientProductEventBestEffort({ eventName: "quality_review_opened", eventVersion: 1, routeKey: "quality_review", entityIds: { courseId: quality.courseId }, idempotencyKey: productEventIdempotencyKey("quality_review_opened", `${quality.courseId}:${new Date().toISOString().slice(0, 10)}`), properties: {} })} className="rounded-xl border border-[var(--line)] p-3 hover:bg-[var(--paper-deep)]"><p className="text-xs text-[var(--muted)]">{card.label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{card.value}</p></Link>)}</div></section>; }
function SessionsSection({ sessions }: { sessions: ActionableDashboard["recentSessions"] }) { if (sessions.length === 0) return <EmptyBlock title="直近の学習" description="最初の学習セッションを開始すると、学習時間・評価・次回復習予定をここに表示します。" href="/review" label="学習を開始" />; return <section className="panel p-5 sm:p-7" aria-labelledby="sessions-title"><p className="eyebrow">Recent sessions</p><h2 id="sessions-title" className="mt-2 text-2xl font-semibold">直近の学習</h2><div className="mt-5 space-y-3 md:hidden">{sessions.map((session) => <article key={session.id} className="rounded-xl border border-[var(--line)] p-4"><p className="font-semibold">{session.courseTitle ?? "教材横断"}</p><p className="mt-1 text-xs text-[var(--muted)]">{new Date(session.startedAt).toLocaleString("ja-JP")}</p><p className="mt-2 text-sm">実績 {session.actualMinutes ?? "—"}分 / 見込み {session.plannedMinutes}分 · {session.completedItems} / {session.totalItems}問（{session.totalItems === 0 ? 0 : Math.round((session.completedItems / session.totalItems) * 100)}%）</p><p className="mt-1 text-xs text-[var(--muted)]">Again / Hard / Good / Easy: {session.againCount} / {session.hardCount} / {session.goodCount} / {session.easyCount}</p><p className="mt-1 text-xs text-[var(--muted)]">次回復習: {session.nextReviewAt ? new Date(session.nextReviewAt).toLocaleString("ja-JP") : "—"}</p><SessionLinks session={session} /></article>)}</div><table className="mt-5 hidden w-full text-left text-sm md:table"><thead className="text-xs text-[var(--muted)]"><tr><th className="p-2">日時</th><th className="p-2">教材</th><th className="p-2">実績 / 見込み</th><th className="p-2">完了</th><th className="p-2">Again / Hard / Good / Easy</th><th className="p-2">次回復習</th><th className="p-2">操作</th></tr></thead><tbody>{sessions.map((session) => <tr className="border-t border-[var(--line)]" key={session.id}><td className="p-2">{new Date(session.startedAt).toLocaleString("ja-JP")}</td><td className="p-2">{session.courseTitle ?? "教材横断"}</td><td className="p-2">{session.actualMinutes ?? "—"}分 / {session.plannedMinutes}分</td><td className="p-2">{session.completedItems} / {session.totalItems}（{session.totalItems === 0 ? 0 : Math.round((session.completedItems / session.totalItems) * 100)}%）</td><td className="p-2">{session.againCount} / {session.hardCount} / {session.goodCount} / {session.easyCount}</td><td className="p-2">{session.nextReviewAt ? new Date(session.nextReviewAt).toLocaleString("ja-JP") : "—"}</td><td className="p-2"><SessionLinks session={session} /></td></tr>)}</tbody></table></section>; }

function SessionLinks({ session }: { session: ActionableDashboard["recentSessions"][number] }) { return <div className="mt-3 flex gap-3 text-xs"><Link className="underline" href={`/review?sessionId=${session.id}`} onClick={() => trackClientProductEventBestEffort({ eventName: "recent_session_opened", eventVersion: 1, routeKey: "study_result", entityIds: { studySessionId: session.id, courseId: session.courseId }, idempotencyKey: productEventIdempotencyKey("recent_session_opened", `${session.id}`), properties: {} })}>結果</Link>{session.courseId ? <Link className="underline" href={`/questions?courseId=${session.courseId}`}>教材</Link> : null}{session.againCount > 0 && session.courseId ? <Link className="underline" href={`/questions?courseId=${session.courseId}`}>Againを確認</Link> : null}</div>; }
function EmptyPlan({ courseId, onCreate, busy }: { courseId: string; onCreate: () => void; busy: boolean }) { return <section className="panel p-6"><h2 className="text-xl font-semibold">今日の学習計画はまだありません</h2><p className="mt-2 text-sm text-[var(--muted)]">承認済み・根拠確認済みの問題から、FSRS の期限を保った計画を作成できます。</p><button className="button-primary mt-4" disabled={busy} onClick={onCreate}><Clock3 size={16} /> 今日の計画を作成</button><Link className="button-secondary ml-3" href={`/questions?courseId=${courseId}&status=approved&grounding=grounded`}>対象問題を確認</Link></section>; }
function EmptyBlock({ title, description, href, label }: { title: string; description: string; href: string; label: string }) { return <section className="panel p-6"><h2 className="text-xl font-semibold">{title}</h2><p className="mt-2 text-sm text-[var(--muted)]">{description}</p><Link className="button-secondary mt-4" href={href}><BookOpen size={16} /> {label}</Link></section>; }
function MetricLink({ label, value, href }: { label: string; value: string; href: string }) { return <Link href={href} className="rounded-xl border border-[var(--line)] p-3 hover:bg-[var(--paper-deep)]"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></Link>; }
function PlanIcon({ icon }: { icon: string }) { return icon === "alert" ? <AlertTriangle size={16} aria-hidden /> : icon === "clock" ? <Clock3 size={16} aria-hidden /> : <CheckCircle2 size={16} aria-hidden />; }
