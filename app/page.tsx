import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BrainCircuit,
  Check,
  FileSearch,
  Layers3,
  Quote,
  RotateCcw,
} from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `${PRODUCT.name} — PDFを、思い出せる知識へ`,
  description: PRODUCT.description,
};

const principles = [
  {
    icon: FileSearch,
    label: "Source grounded",
    title: "根拠を失わない",
    body: "問題・正解・解説のすべてを、元PDFのページと文章へ結びつけます。",
  },
  {
    icon: BrainCircuit,
    label: "Active recall",
    title: "思い出すことで学ぶ",
    body: "答えを先に見せず、知識の性質に合った短い想起課題へ変換します。",
  },
  {
    icon: RotateCcw,
    label: "FSRS scheduling",
    title: "忘れる前に戻る",
    body: "固定間隔ではなく、あなたの記憶状態から次の復習日を更新します。",
  },
] as const;

export default function Home() {
  return (
    <main className="landing-shell">
      <header className="landing-nav">
        <Link href="/" aria-label={`${PRODUCT.name} トップ`}>
          <BrandMark />
        </Link>
        <nav className="flex items-center gap-2" aria-label="アカウント">
          <Link className="button-secondary" href="/rounds">
            Rounds demo
          </Link>
          <Link className="button-ghost hidden sm:inline-flex" href="/login">
            ログイン
          </Link>
          <Link className="button-primary" href="/signup">
            はじめる <ArrowRight size={16} />
          </Link>
        </nav>
      </header>

      <section className="hero-grid">
        <div className="hero-copy">
          <div className="status-pill">
            <span className="status-dot" />
            Closed beta · Learning system
          </div>
          <h1 className="hero-title">
            読むためのPDFを、
            <span>思い出せる知識</span>へ。
          </h1>
          <p className="hero-lead">
            PDFの内容を要約して終わらせない。知識を見極め、根拠付きの想起課題へ再設計し、定着する日まで復習を管理します。
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link className="button-primary button-large" href="/rounds">
              Start a Round <ArrowRight size={18} />
            </Link>
            <Link className="button-secondary button-large" href="/signup">
              無料で学習スペースを作る
            </Link>
          </div>
          <div className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--muted)]">
            {["元ページを保持", "1問1論点", "ユーザー評価で復習更新"].map((item) => (
              <span className="inline-flex items-center gap-1.5" key={item}>
                <Check size={13} className="text-[var(--accent-deep)]" /> {item}
              </span>
            ))}
          </div>
        </div>

        <div className="hero-demo" aria-label="学習カードのプレビュー">
          <div className="demo-orbit demo-orbit-one" />
          <div className="demo-orbit demo-orbit-two" />
          <div className="study-card">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              <span>Today · 07 / 12</span>
              <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent-deep)]">Good</span>
            </div>
            <div className="my-7 h-px bg-[var(--line)]" />
            <p className="text-xs font-semibold text-[var(--accent-deep)]">認知心理学 · 記憶</p>
            <p className="mt-3 text-xl font-semibold leading-8 tracking-[-0.03em]">
              検索練習が長期保持を高める効果を何と呼ぶ？
            </p>
            <div className="mt-6 rounded-xl border border-[var(--line)] bg-white/70 p-4">
              <p className="text-xs text-[var(--muted)]">あなたの回答</p>
              <p className="mt-2 text-sm font-medium">テスト効果</p>
            </div>
            <div className="mt-4 flex items-center justify-between text-xs text-[var(--muted)]">
              <span>根拠 · p.24</span>
              <span>18秒</span>
            </div>
          </div>
          <div className="source-chip">
            <Layers3 size={15} /> PDF → Knowledge → Recall
          </div>
        </div>
      </section>

      <section className="principles-section">
        <div className="max-w-xl">
          <p className="eyebrow">Designed for durable memory</p>
          <h2 className="section-title">知識の形を見極めて、学び方を変える。</h2>
        </div>
        <div className="principle-grid">
          {principles.map((principle, index) => {
            const Icon = principle.icon;
            return (
              <article className="principle-card" key={principle.title}>
                <div className="flex items-start justify-between">
                  <span className="principle-icon"><Icon size={20} /></span>
                  <span className="font-mono text-xs text-[var(--faint)]">0{index + 1}</span>
                </div>
                <p className="mt-7 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-deep)]">{principle.label}</p>
                <h3 className="mt-2 text-lg font-semibold">{principle.title}</h3>
                <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{principle.body}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="manifesto">
        <Quote size={28} strokeWidth={1.4} aria-hidden="true" />
        <p>「わかった」を、明日も思い出せる状態へ。</p>
        <Link className="button-primary" href="/signup">
          学習を始める <ArrowRight size={16} />
        </Link>
      </section>

      <footer className="landing-footer">
        <BrandMark />
        <div className="flex flex-wrap gap-3"><Link href="/terms">利用条件（βドラフト）</Link><Link href="/privacy">プライバシー</Link><Link href="/support">問い合わせ</Link></div>
        <p>© 2026 {PRODUCT.name}. Closed beta.</p>
      </footer>
    </main>
  );
}
