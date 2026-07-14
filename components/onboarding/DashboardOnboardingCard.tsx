"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { z } from "zod";
import { activationStatusSchema, onboardingPlanSchema } from "@/features/onboarding/schema";

const responseSchema = z.object({ activation: activationStatusSchema, plan: onboardingPlanSchema });

export function DashboardOnboardingCard() {
  const [data, setData] = useState<z.infer<typeof responseSchema> | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/onboarding", { cache: "no-store" }).then(async (response) => {
      const body: unknown = await response.json().catch(() => null);
      const parsed = responseSchema.safeParse(body);
      if (active && response.ok && parsed.success) setData(parsed.data);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!data || data.activation.activated) return null;
  return <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper-deep)] p-4 sm:p-5" aria-labelledby="dashboard-onboarding-title">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="eyebrow">Getting started</p><h2 id="dashboard-onboarding-title" className="mt-1 text-base font-semibold">設定を続ける</h2></div><span className="text-xs font-semibold text-[var(--muted)]">{data.plan.progressPercent}%</span></div>
    <p className="mt-2 text-sm text-[var(--muted)]">次に：{data.plan.primaryAction.label}</p>
    <progress className="mt-3 h-1.5 w-full accent-[var(--accent)]" value={data.plan.progressPercent} max={100}>{data.plan.progressPercent}%</progress>
    <Link className="button-secondary mt-4" href="/onboarding">オンボーディングを再開</Link>
  </section>;
}
