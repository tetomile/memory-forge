"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Clock3, Flame, Play } from "lucide-react";
import { z } from "zod";
import { DailyPrescription } from "@/components/review/DailyPrescription";

const dashboardSchema = z.object({
  timezone: z.string(), dueCount: z.number().int().nonnegative(), overdueCount: z.number().int().nonnegative(),
  estimatedMinutes: z.number().int().nonnegative(), forecast: z.array(z.object({ date: z.string(), count: z.number().int().nonnegative() })),
});

export function DashboardOverview() {
  const [data, setData] = useState<z.infer<typeof dashboardSchema> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/study/dashboard").then(async (response) => {
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error("学習データを取得できませんでした");
      const parsed = dashboardSchema.safeParse(body);
      if (!parsed.success) throw new Error("学習データの形式が不正です");
      setData(parsed.data);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "学習データを取得できませんでした"));
  }, []);

  if (error) return <section className="panel p-6 text-sm text-[var(--muted)]">{error}。Supabase接続後に実データを表示します。</section>;
  const metrics = [
    { label: "今日の復習", value: data?.dueCount ?? "—", unit: "問", icon: BookOpen },
    { label: "推定時間", value: data?.estimatedMinutes ?? "—", unit: "分", icon: Clock3 },
    { label: "期限超過", value: data?.overdueCount ?? "—", unit: "問", icon: Flame },
  ];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return <article className="metric-card" key={metric.label}><div className="flex items-center justify-between"><p className="text-xs font-medium text-[var(--muted)]">{metric.label}</p><Icon size={17} className="text-[var(--accent-deep)]" /></div><p className="mt-5 flex items-baseline gap-1.5"><span className="text-4xl font-semibold tracking-[-.06em] tabular-nums">{metric.value}</span><span className="text-xs text-[var(--muted)]">{metric.unit}</span></p></article>;
        })}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_.9fr]">
        <section className="panel p-5 sm:p-7"><p className="eyebrow">Today&apos;s session</p><h2 className="mt-3 text-2xl font-semibold tracking-[-.04em]">今日の復習を始めましょう</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">期限超過、FSRSのdue、重要度、回答履歴をもとに出題順を決めます。</p><Link className="button-primary mt-5" href="/review">学習を開始 <Play size={16} /></Link></section>
        <section className="panel p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="font-semibold">7日間の復習予定</h2><span className="text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--faint)]">{data?.timezone ?? "…"}</span></div><div className="mt-6 grid grid-cols-7 gap-2">{(data?.forecast ?? Array.from({ length: 7 }, () => ({ date: "—", count: 0 }))).map((day) => <div className="text-center" key={day.date}><div className="mx-auto flex h-16 items-end"><div className="w-full rounded-t bg-[var(--accent-soft)]" style={{ height: `${Math.max(6, day.count * 8)}px` }} /></div><p className="mt-2 text-xs font-semibold">{day.count}</p><p className="text-[10px] text-[var(--muted)]">{day.date.slice(5)}</p></div>)}</div></section>
      </div>
      <DailyPrescription />
    </>
  );
}
