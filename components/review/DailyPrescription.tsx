"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import {
  dailyPrescriptionReasonLabel,
  dailyPrescriptionSchema,
  type DailyPrescription,
} from "@/features/prescription/schema";

const courseListSchema = z.object({ courses: z.array(z.object({ id: z.uuid(), title: z.string().min(1) })) });

const planStatusLabel: Record<DailyPrescription["planStatus"], string> = {
  on_track: "予定どおり",
  at_risk: "少し調整が必要",
  overloaded: "負荷を調整しましょう",
  no_exam_date: "通常復習モード",
  completed: "導入は完了しています",
};

export function DailyPrescription() {
  const router = useRouter();
  const [courses, setCourses] = useState<z.infer<typeof courseListSchema>["courses"]>([]);
  const [courseId, setCourseId] = useState("");
  const [prescription, setPrescription] = useState<DailyPrescription | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    void fetch("/api/study/dashboard").then(readJson).then((body: unknown) => {
      const parsed = courseListSchema.safeParse(body);
      if (!parsed.success) throw new Error("教材一覧の形式が不正です");
      setCourses(parsed.data.courses);
      setCourseId((current) => current || parsed.data.courses[0]?.id || "");
    }).catch((cause: unknown) => setError(messageFor(cause, "教材一覧を取得できませんでした")));
  }, []);

  useEffect(() => {
    if (!courseId) {
      return;
    }
    void loadPrescription(courseId, false);
  }, [courseId]);

  async function loadPrescription(targetCourseId: string, recalculate: boolean) {
    setLoading(true);
    setError(null);
    try {
      const response = recalculate
        ? await fetch("/api/study/prescriptions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: targetCourseId }) })
        : await fetch(`/api/study/prescriptions?courseId=${encodeURIComponent(targetCourseId)}`);
      const body: unknown = await readJson(response);
      const parsed = dailyPrescriptionSchema.safeParse(body);
      if (!parsed.success) throw new Error("学習処方の形式が不正です");
      setPrescription(parsed.data);
    } catch (cause: unknown) {
      setError(messageFor(cause, "今日の学習処方を取得できませんでした"));
    } finally {
      setLoading(false);
    }
  }

  async function startStudy() {
    if (!prescription?.id) return;
    setStarting(true);
    setError(null);
    try {
      const response = await fetch(`/api/study/prescriptions/${prescription.id}/start`, { method: "POST" });
      await readJson(response);
      router.push("/review");
    } catch (cause: unknown) {
      setError(messageFor(cause, "学習セッションを開始できませんでした"));
    } finally {
      setStarting(false);
    }
  }

  return (
    <section className="panel mt-6 p-5 sm:p-7" aria-labelledby="daily-prescription-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="eyebrow">Daily prescription</p><h2 id="daily-prescription-title" className="mt-2 text-2xl font-semibold tracking-[-.04em]">今日の学習処方</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">FSRSの復習期限を保ったまま、利用できる時間に合わせて学習順を提案します。</p></div>
        {courses.length > 1 ? <label className="text-sm text-[var(--muted)]">教材<select className="ml-2 rounded-md border border-[var(--border)] bg-transparent px-2 py-1 text-[var(--foreground)]" value={courseId} onChange={(event) => setCourseId(event.target.value)}>{courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select></label> : null}
      </div>
      {error ? <p className="mt-5 text-sm text-red-700">{error}</p> : null}
      {!loading && courses.length === 0 ? <p className="mt-5 text-sm text-[var(--muted)]">有効な教材を作成すると、ここに今日の学習処方を表示します。</p> : null}
      {loading ? <p className="mt-5 text-sm text-[var(--muted)]">今日の学習処方を計算しています…</p> : null}
      {prescription ? <div className="mt-6 space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Metric label="学習時間" value={`${prescription.estimatedMinutes} / ${prescription.dailyStudyMinutes}分`} />
          <Metric label="今日の復習" value={`${prescription.dueCount}問`} />
          <Metric label="誤答修復の確認" value={`${prescription.items.filter((item) => item.recallRepairId).length}問`} />
          <Metric label="新規導入" value={`${prescription.newCount}問`} />
          <Metric label="期限超過" value={`${prescription.overdueCount}問`} />
        </div>
        <div className="rounded-lg border border-[var(--border)] p-4 text-sm"><p className="font-semibold">{planStatusLabel[prescription.planStatus]}</p><p className="mt-1 text-[var(--muted)]">{prescription.examDate ? `試験まで${prescription.daysUntilExam ?? 0}日。` : "試験日未設定のため、通常復習を優先します。"} {prescription.deferredDueCount > 0 ? `今日処理しきれない復習は${prescription.deferredDueCount}問です。持ち越しを可視化しており、すべてを一度に終える必要はありません。` : ""}</p></div>
        {prescription.items.some((item) => item.recallRepairId) ? <div className="rounded-lg bg-[var(--accent-soft)] p-4 text-sm"><p className="font-semibold">誤答修復の確認を今日の学習へ追加しました</p><p className="mt-1 text-[var(--muted)]">通常の期限超過復習を優先したまま、試験日と学習予定に合わせて再確認します。学習時間と問題数は増やしません。</p></div> : null}
        {prescription.overload ? <div className="rounded-lg bg-[var(--accent-soft)] p-4 text-sm"><p className="font-semibold">負荷の調整案</p><p className="mt-1 text-[var(--muted)]">{prescription.overload.message}</p><p className="mt-1 text-[var(--muted)]">目安としてあと{prescription.overload.additionalMinutesSuggested}分、または新規導入を止める選択肢があります。設定は自動では変更しません。</p></div> : null}
        <div className="grid gap-5 lg:grid-cols-2">
          <div><h3 className="font-semibold">優先テーマ</h3><div className="mt-3 flex flex-wrap gap-2">{prescription.priorityTopics.length > 0 ? prescription.priorityTopics.map((topic) => <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs" key={topic.chapter}>{topic.chapter} · {topic.itemCount}問</span>) : <span className="text-sm text-[var(--muted)]">現在選定された問題はありません。</span>}</div></div>
          <div><h3 className="font-semibold">7日間の負荷予測</h3><p className="mt-1 text-xs text-[var(--muted)]">新規問題による将来分は近似値です。</p><div className="mt-3 grid grid-cols-7 gap-1">{prescription.sevenDayForecast.map((day) => <div className="rounded bg-[var(--accent-soft)] p-1 text-center text-[10px]" key={day.date}><p>{day.date.slice(5)}</p><p className="mt-1 font-semibold">{day.expectedTotalMinutes}分</p><p>{day.dueReviewCount}復習</p></div>)}</div></div>
        </div>
        <div><h3 className="font-semibold">選定した問題と理由</h3><ol className="mt-3 space-y-2">{prescription.items.map((item) => <li className="rounded-md border border-[var(--border)] p-3 text-sm" key={item.learningObjectId}><div className="flex flex-wrap justify-between gap-2"><span>{item.order}. {item.chapter}</span><span className="text-[var(--muted)]">約{item.estimatedSeconds}秒</span></div><p className="mt-1 text-xs text-[var(--muted)]">{item.reasonCodes.map((code) => dailyPrescriptionReasonLabel[code]).join("・")}</p>{item.recallRepairId ? <p className="mt-2 text-xs font-semibold text-[var(--foreground)]">再確認予定: {recallRepairTargetLabel(item.recallRepairTargetDate, prescription.prescriptionDate, item.recallRepairPolicy)}</p> : null}</li>)}</ol></div>
        <div className="flex flex-wrap gap-3"><button className="button-primary" type="button" disabled={!prescription.id || prescription.items.length === 0 || starting} onClick={() => void startStudy()}>{starting ? "開始しています…" : "この処方で学習を開始"}</button><button className="button-secondary" type="button" disabled={!courseId || loading} onClick={() => void loadPrescription(courseId, true)}>現在の状態で再計算</button></div>
      </div> : null}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-[var(--border)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = z.object({ error: z.string() }).safeParse(body);
    throw new Error(message.success ? message.data.error : "リクエストに失敗しました");
  }
  return body;
}

function messageFor(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function recallRepairTargetLabel(targetDate: string | null | undefined, prescriptionDate: string, policy: string | null | undefined): string {
  if (policy === "fsrs_due") return "FSRSの通常復習に合わせて確認";
  if (!targetDate || targetDate === prescriptionDate) return "今日の学習";
  const tomorrow = new Date(`${prescriptionDate}T12:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (targetDate === tomorrow.toISOString().slice(0, 10)) return "明日";
  return `${targetDate.slice(5).replace("-", "/")}の学習`;
}
