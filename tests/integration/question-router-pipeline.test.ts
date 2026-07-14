import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { routeQuestionType } from "@/features/question-router/router";
import { sampleCourseTemplate } from "@/features/onboarding/sample-course";

const migration = readFileSync(new URL("../../supabase/migrations/20260714210000_phase6_question_type_router.sql", import.meta.url), "utf8");
const processRoute = readFileSync(new URL("../../app/api/learning-objects/process/route.ts", import.meta.url), "utf8");
const previewRoute = readFileSync(new URL("../../app/api/learning-objects/route/route.ts", import.meta.url), "utf8");

describe("Question Router integration contracts", () => {
  it("persists versioned routing snapshots and isolates them with owner RLS", () => {
    expect(migration).toContain("create table public.question_route_decisions");
    expect(migration).toContain("router_version text not null check (router_version = 'question-router-v1')");
    expect(migration).toContain("taxonomy_version_snapshot text");
    expect(migration).toContain("generation_preference_snapshot public.generation_preference");
    expect(migration).toContain("exam_type_snapshot public.medical_exam_type");
    expect(migration).toContain("alter table public.question_route_decisions enable row level security");
    expect(migration).toContain("user_id = (select auth.uid())");
    expect(migration).toContain("public.owns_course(course_id)");
    expect(migration).toContain("public.owns_knowledge_item(knowledge_item_id)");
    expect(migration).toContain("create or replace function public.validate_question_route_decision()");
    expect(migration).toContain("lo.knowledge_item_id = new.knowledge_item_id");
  });

  it("connects preview and generation through ownership recheck, provider type, Grounding, and failure states", () => {
    expect(previewRoute).toContain("prepareQuestionRoute");
    expect(processRoute).toContain("status: \"generation_started\"");
    expect(processRoute).toContain("forceType: route.selectedQuestionType");
    expect(processRoute).toContain("processLearningObjectForKnowledgeItem");
    expect(processRoute).toContain("regenerateKnowledgeItemCandidates");
    expect(processRoute).toContain("grounding_failed");
    expect(processRoute).toContain("duplicate_skipped");
  });

  it("keeps Sample Course source templates immutable and Generic routing available", () => {
    const before = JSON.stringify(sampleCourseTemplate);
    const generic = routeQuestionType({ learningMode: "general", examType: "custom", learnerLevel: "beginner", generationPreference: "balanced", category: "other", importance: "standard", descriptionLength: 20, sourceExcerptLength: 60, hasMultiplePoints: false, taxonomyAssignments: [], existingObjects: [], manualOverride: null });
    expect(generic).toMatchObject({ selectedQuestionType: "atomic_qa", usedTaxonomy: false, usedFallback: true });
    expect(JSON.stringify(sampleCourseTemplate)).toBe(before);
    expect(sampleCourseTemplate.items).toHaveLength(13);
  });

  it("adds only content-free router Product Event properties", () => {
    for (const name of ["question_route_previewed", "question_route_overridden", "learning_object_generation_started", "learning_object_generation_completed", "learning_object_generation_failed"]) expect(migration).toContain(`'${name}'`);
    expect(migration).not.toMatch(/question_route_previewed[^\n]+(?:prompt|answer|excerpt|content)/);
  });
});
