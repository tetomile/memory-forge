import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Clock3,
  Flame,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";

const metrics = [
  { label: "今日の復習", value: "0", unit: "問", icon: BookOpen },
  { label: "推定時間", value: "—", unit: "分", icon: Clock3 },
  { label: "期限超過", value: "0", unit: "問", icon: Flame },
  { label: "試験まで", value: "—", unit: "日", icon: CalendarClock },
] as const;

export default function DashboardPage() {
  return (
    <AppShell eyebrow="Daily focus" title="今日、何を覚える？">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <article className="metric-card" key={metric.label}>
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-[var(--muted)]">{metric.label}</p>
                <Icon size={17} strokeWidth={1.7} className="text-[var(--accent-deep)]" />
              </div>
              <p className="mt-5 flex items-baseline gap-1.5">
                <span className="text-4xl font-semibold tracking-[-.06em] tabular-nums">{metric.value}</span>
                <span className="text-xs text-[var(--muted)]">{metric.unit}</span>
              </p>
            </article>
          );
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_.9fr]">
        <section className="panel overflow-hidden">
          <div className="border-b border-[var(--line)] p-5 sm:p-7">
            <p className="eyebrow">Today&apos;s session</p>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-[-.04em]">最初の教材を追加しましょう</h2>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">PDFを登録すると、処理状況と今日の復習がここに集まります。</p>
              </div>
              <span className="rounded-full bg-[var(--paper-deep)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)]">0 cards due</span>
            </div>
          </div>
          <div className="p-5 sm:p-7">
            <div className="empty-state px-6">
              <div>
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-deep)]"><Upload size={21} /></span>
                <p className="mt-4 font-semibold">復習キューはまだ空です</p>
                <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[var(--muted)]">まずPDFと学習目的を登録し、知識項目を生成する準備をします。</p>
                <Link className="button-primary mt-5" href="/upload">PDFを追加 <ArrowRight size={16} /></Link>
              </div>
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <section className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">7日間の復習予定</h2>
              <span className="text-[10px] font-semibold uppercase tracking-[.12em] text-[var(--faint)]">Forecast</span>
            </div>
            <div className="mt-7 flex h-32 items-end justify-between gap-2" aria-label="今後7日間は復習予定なし">
              {["金", "土", "日", "月", "火", "水", "木"].map((day, index) => (
                <div className="flex h-full flex-1 flex-col items-center justify-end gap-2" key={day}>
                  <div className="w-full rounded-t-md bg-[var(--paper-deep)]" style={{ height: `${12 + (index % 3) * 4}px` }} />
                  <span className="text-[10px] text-[var(--muted)]">{day}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 border-t border-[var(--line)] pt-4 text-xs leading-5 text-[var(--muted)]">教材の公開後、FSRSの期限から予定数を表示します。</p>
          </section>

          <section className="rounded-[18px] bg-[var(--forest)] p-6 text-white">
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-white/50">Memory note</p>
            <p className="mt-4 text-lg font-medium leading-7 tracking-[-.02em]">答えを見る前の数秒が、記憶を強くする。</p>
            <p className="mt-3 text-xs leading-5 text-white/55">Memory Forgeは、回答前に正解を表示しません。</p>
          </section>
        </aside>
      </div>
    </AppShell>
  );
}
