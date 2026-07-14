"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpenText,
  BookMarked,
  ChevronRight,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { useState } from "react";
import { BrandMark } from "@/components/brand/BrandMark";
import { SetupNotice } from "@/components/ui/SetupNotice";
import { BetaSafetyNotice } from "@/components/ui/BetaSafetyNotice";
import { createClient } from "@/lib/supabase/client";

const navItems = [
  { href: "/dashboard", label: "今日の学習", icon: LayoutDashboard },
  { href: "/onboarding", label: "学習プロファイル", icon: Settings },
  { href: "/upload", label: "PDFを追加", icon: FileUp },
  { href: "/materials", label: "教材", icon: BookOpenText },
  { href: "/knowledge", label: "知識項目", icon: Network },
  { href: "/questions", label: "生成問題", icon: BookMarked },
  { href: "/review", label: "復習", icon: Sparkles },
  { href: "/analytics", label: "分析", icon: BarChart3 },
  { href: "/settings", label: "設定", icon: Settings },
] as const;

export function AppShell({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const configured = Boolean(createClient());

  async function signOut() {
    const supabase = createClient();
    if (supabase) await supabase.auth.signOut();
    window.location.assign("/");
  }

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      <header className="mobile-header">
        <Link href="/dashboard" aria-label="ダッシュボードへ">
          <BrandMark />
        </Link>
        <button
          className="icon-button"
          type="button"
          aria-label={menuOpen ? "メニューを閉じる" : "メニューを開く"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>

      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="px-6 pb-8 pt-7">
          <Link href="/dashboard" onClick={() => setMenuOpen(false)}>
            <BrandMark />
          </Link>
        </div>
        <nav className="flex-1 px-3" aria-label="メインナビゲーション">
          {navItems.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
                {active && <ChevronRight className="ml-auto" size={15} />}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-[var(--line)] p-4">
          {!configured && <SetupNotice compact />}
          <button className="nav-link mt-2 w-full" type="button" onClick={signOut}>
            <LogOut size={18} strokeWidth={1.8} aria-hidden="true" />
            <span>{configured ? "ログアウト" : "プレビューを終了"}</span>
          </button>
        </div>
      </aside>

      {menuOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="メニューを閉じる"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <main className="app-main">
        <div className="page-frame">
          <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">{eyebrow}</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">
                {title}
              </h1>
            </div>
            <p className="text-xs font-medium tabular-nums text-[var(--muted)]">
              2026.07.10 · Asia/Tokyo
            </p>
          </header>
          <BetaSafetyNotice />
          {children}
        </div>
      </main>
    </div>
  );
}
