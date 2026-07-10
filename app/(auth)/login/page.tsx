import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "@/components/auth/AuthForm";
import { BrandMark } from "@/components/brand/BrandMark";

export const metadata: Metadata = { title: "ログイン" };

export default function LoginPage() {
  return (
    <div className="auth-card">
      <Link className="mb-12 inline-flex md:hidden" href="/"><BrandMark /></Link>
      <p className="eyebrow">Welcome back</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-.045em]">学習を再開する</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">今日の復習は、記憶が薄れる前の短い再会です。</p>
      <AuthForm mode="login" />
    </div>
  );
}
