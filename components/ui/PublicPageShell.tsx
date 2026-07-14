import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/brand/BrandMark";
import { PRODUCT } from "@/config/product";

export function PublicPageShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="public-page-shell">
      <header className="landing-nav">
        <Link href="/" aria-label={`${PRODUCT.name} トップ`}>
          <BrandMark />
        </Link>
        <nav className="flex flex-wrap items-center gap-3 text-sm" aria-label="公開ページ">
          <Link href="/privacy">プライバシー</Link>
          <Link href="/terms">利用条件</Link>
          <Link href="/support">問い合わせ</Link>
        </nav>
      </header>
      <article className="public-page-content">
        <p className="eyebrow">Memory Forge beta</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">
          {title}
        </h1>
        {children}
      </article>
    </main>
  );
}
