"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { MEDICAL_TAXONOMY_VERSION, medicalTaxonomyDimensionLabels } from "@/features/medical-taxonomy/definitions";
import { knowledgeItemTaxonomyAssignmentSchema } from "@/features/medical-taxonomy/schema";

const responseSchema = z.object({
  taxonomyVersion: z.literal(MEDICAL_TAXONOMY_VERSION),
  assignments: z.array(knowledgeItemTaxonomyAssignmentSchema),
});

export function MedicalTaxonomyBadges({ knowledgeItemId }: { knowledgeItemId: string }) {
  const [assignments, setAssignments] = useState<z.infer<typeof knowledgeItemTaxonomyAssignmentSchema>[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/medical-taxonomy?knowledgeItemId=${encodeURIComponent(knowledgeItemId)}`, { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() as Promise<unknown> : null)
      .then((value) => {
        const parsed = responseSchema.safeParse(value);
        if (parsed.success) setAssignments(parsed.data.assignments);
      }).catch(() => {
        // Taxonomy display failure must not interrupt problem confirmation.
      });
    return () => controller.abort();
  }, [knowledgeItemId]);
  return (
    <section className="panel p-5 sm:p-6" aria-label="医学分類">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">医学分類</h2><span className="text-[10px] text-[var(--faint)]">{MEDICAL_TAXONOMY_VERSION}</span></div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(medicalTaxonomyDimensionLabels).map(([dimension, label]) => {
          const own = assignments.filter((assignment) => assignment.term.dimension === dimension && assignment.reviewStatus !== "rejected");
          return <div key={dimension} className="rounded-xl bg-[var(--paper-deep)] p-3"><p className="text-[10px] font-semibold text-[var(--muted)]">{label}</p><p className="mt-2 text-xs">{own.length ? own.map((assignment) => assignment.term.labelJa).join(" / ") : "未分類"}</p>{own.length > 0 && <p className="mt-1 text-[9px] text-[var(--faint)]">{own.map((assignment) => assignment.reviewStatus === "confirmed" ? "確認済み" : "提案").join(" / ")}</p>}</div>;
        })}
      </div>
      <p className="mt-3 text-[10px] text-[var(--faint)]">分類は問題の内容整理に使用し、習熟度や正答率を表しません。</p>
    </section>
  );
}
