import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { medicalTaxonomyTerms } from "@/features/medical-taxonomy/definitions";
import { sampleCourseTemplate } from "@/features/onboarding/sample-course";
import { createDailyPrescription } from "@/features/prescription/algorithm";
import type { PrescriptionCandidate, PrescriptionProfile } from "@/features/prescription/schema";

const migration = readFileSync(new URL("../../supabase/migrations/20260714200000_phase6_medical_taxonomy.sql", import.meta.url), "utf8");

describe("medical taxonomy integration contracts", () => {
  it("seeds the same 63 versioned term codes in SQL and TypeScript", () => {
    for (const term of medicalTaxonomyTerms) expect(migration).toContain(`'${term.code}'`);
    expect(migration.match(/\('medical-v1',\s*'(?:discipline|organ_system|knowledge_kind|clinical_task|exam_relevance)'/g)).toHaveLength(63);
  });

  it("gives every Sample Course item a complete deterministic medical classification", () => {
    expect(sampleCourseTemplate.taxonomy).toMatchObject({ version: "medical-v1", discipline: "physiology", primaryOrganSystem: "cardiovascular", examRelevance: "cbt" });
    expect(sampleCourseTemplate.items).toHaveLength(13);
    expect(sampleCourseTemplate.items.every((item) => item.taxonomy.knowledgeKind.length > 0 && item.taxonomy.clinicalTask.length > 0)).toBe(true);
  });

  it("uses taxonomy only to break ties between new medical items and keeps generic behavior unchanged", () => {
    const candidates = [candidate("1", "definition"), candidate("2", "procedure")];
    const medical = createDailyPrescription({ now: new Date("2026-07-14T00:00:00.000Z"), profile: profile("medicine", "cbt"), candidates });
    const generic = createDailyPrescription({ now: new Date("2026-07-14T00:00:00.000Z"), profile: profile("general", "cbt"), candidates });
    expect(medical.items[0]?.learningObjectId).toBe(id("1"));
    expect(generic.items[0]?.learningObjectId).toBe(id("1"));
    expect(candidates.every((value) => value.state === null)).toBe(true);
  });

  it("persists deterministic automatic labels through an owner-scoped RPC without free-form terms", () => {
    const automaticMigration = readFileSync(new URL("../../supabase/migrations/20260715110000_phase6_automatic_medical_taxonomy.sql", import.meta.url), "utf8");
    expect(automaticMigration).toContain("create or replace function public.persist_own_automatic_medical_taxonomy");
    expect(automaticMigration).toContain("v_user_id uuid := auth.uid()");
    expect(automaticMigration).toContain("c.learning_mode = 'medicine'");
    expect(automaticMigration).toContain("assignment_source = 'user'");
    expect(automaticMigration).toContain("rule:medical-auto-v1");
    expect(automaticMigration).toContain("Active taxonomy term not found");
    expect(automaticMigration).toContain("grant execute on function public.persist_own_automatic_medical_taxonomy(uuid, jsonb, boolean) to authenticated");
    expect(automaticMigration).not.toMatch(/grant execute[^;]+persist_own_automatic_medical_taxonomy[^;]+to anon/);
  });
});

function candidate(value: string, code: string): PrescriptionCandidate { return { learningObjectId: id(value), knowledgeItemId: id(`9${value}`), type: "atomic_qa", importance: "standard", category: "other", chapter: "医学", groundingStatus: "grounded", isPrerequisite: false, state: null, history: { againCount: 0, hardCount: 0, hintCount: 0 }, medicalTaxonomy: [{ taxonomyVersion: "medical-v1", dimension: "knowledge_kind", code, assignmentSource: "user", reviewStatus: "confirmed" }] }; }
function profile(learningMode: PrescriptionProfile["learningMode"], examType: PrescriptionProfile["examType"]): PrescriptionProfile { return { courseId: id("8"), profileVersion: 1, learningMode, examType, learnerLevel: "intermediate", examDate: null, dailyStudyMinutes: 10, goal: "", generationPreference: "balanced", timezone: "Asia/Tokyo" }; }
function id(value: string): string { return `00000000-0000-4000-8000-${value.padStart(12, "0")}`; }
