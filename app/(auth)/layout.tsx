import Link from "next/link";
import { BookOpenCheck, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { PRODUCT } from "@/config/product";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth-shell">
      <aside className="auth-aside">
        <Link className="relative z-10 brightness-0 invert" href="/">
          <BrandMark />
        </Link>
        <div className="relative z-10 max-w-md">
          <p className="text-xs font-semibold uppercase tracking-[.17em] text-white/55">Build durable memory</p>
          <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-[-.05em]">
            知識を読むだけでなく、<br />思い出せる形にする。
          </h1>
          <p className="mt-5 text-sm leading-7 text-white/70">{PRODUCT.description}</p>
          <div className="mt-9 grid gap-3 text-xs text-white/76">
            <span className="flex items-center gap-2"><BookOpenCheck size={16} /> 元PDFの根拠とページを保持</span>
            <span className="flex items-center gap-2"><ShieldCheck size={16} /> RLSでユーザーデータを分離</span>
          </div>
        </div>
        <p className="relative z-10 text-[10px] uppercase tracking-[.15em] text-white/40">Memory science × source grounding</p>
      </aside>
      <section className="auth-main">{children}</section>
    </main>
  );
}
