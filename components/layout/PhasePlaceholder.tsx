import type { ReactNode } from "react";
import { Construction } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";

export function PhasePlaceholder({
  title,
  eyebrow,
  phase,
  description,
  children,
}: {
  title: string;
  eyebrow: string;
  phase: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <AppShell eyebrow={eyebrow} title={title}>
      <section className="panel p-6 sm:p-10">
        <div className="grid min-h-[360px] place-items-center text-center">
          <div className="max-w-lg">
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-deep)]"><Construction size={24} /></span>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[.16em] text-[var(--accent-deep)]">{phase}</p>
            <h2 className="mt-3 text-2xl font-semibold tracking-[-.04em]">基盤は準備済みです</h2>
            <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{description}</p>
            {children}
          </div>
        </div>
      </section>
    </AppShell>
  );
}
