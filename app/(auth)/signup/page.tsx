import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth/AuthForm";
import { BrandMark } from "@/components/brand/BrandMark";

export const metadata: Metadata = { title: "アカウント作成" };

export default function SignupPage() {
  return (
    <div className="auth-card">
      <Link className="mb-10 inline-flex md:hidden" href="/"><BrandMark /></Link>
      <p className="eyebrow">Start forging</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-.045em]">学習スペースを作る</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">登録後、最初のPDFから学習条件を設定できます。</p>
      <AuthForm mode="signup" />
      <p className="mt-5 text-center text-[10px] leading-5 text-[var(--faint)]">登録すると、<Link className="underline" href="/terms">利用条件（βドラフト）</Link>と<Link className="underline" href="/privacy">プライバシー</Link>を確認したものとみなされます。</p>
    </div>
  );
}
