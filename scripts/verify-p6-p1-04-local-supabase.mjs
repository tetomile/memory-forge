import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = localStatus();
for (const key of ["API_URL", "ANON_KEY", "SERVICE_ROLE_KEY"]) {
  if (typeof status[key] !== "string") throw new Error(`Local Supabase ${key} is unavailable`);
}

const userA = await testUser("a");
const userB = await testUser("b");
const fixtureA = await createFixture(userA, "a", [
  "similarities_and_differences",
  "differences_only",
  "choose_distinguishing_feature",
]);
const fixtureB = await createFixture(userB, "b", ["differences_only"]);

await verifyOwner(userA, fixtureA);
await verifyOwner(userB, fixtureB);
await verifyCrossUser(userA, fixtureA, userB, fixtureB);
await verifyCrossUser(userB, fixtureB, userA, fixtureA);
await verifyEditAndRevalidate(userA, fixtureA);
const review = await verifyStudyFsrsPrescriptionAndFeedback(userA, fixtureA);
await verifyMetricsAndEventIsolation(userA, userB, fixtureA, review);

console.log(
  "P6-P1-04 local Supabase verification passed: Fresh Compare/Contrast schema, all three modes, Grounding, edit/revalidation, approval, bidirectional RLS/RPC/Storage, Study/FSRS/prescription/feedback/dashboard metrics, and Product Event failure isolation.",
);

function localStatus() {
  const cli = new URL("../node_modules/supabase/dist/supabase.js", import.meta.url);
  return JSON.parse(
    execFileSync(process.execPath, [cli.pathname, "status", "--output", "json"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}

async function createFixture(user, label, modes) {
  const course = await requireData(
    user.client
      .from("courses")
      .insert({ user_id: user.id, title: `Compare Contrast ${label}`, learning_mode: "medicine", status: "active" })
      .select("id")
      .single(),
    "course",
  );
  const profile = await requireData(
    user.client
      .from("course_study_profiles")
      .insert({
        course_id: course.id,
        user_id: user.id,
        learning_mode: "medicine",
        exam_type: "cbt",
        learner_level: "intermediate",
        daily_study_minutes: 10,
        goal: "",
        generation_preference: "balanced",
      })
      .select("profile_version")
      .single(),
    "profile",
  );
  const documentId = randomUUID();
  const storagePath = `${user.id}/${course.id}/${documentId}/compare-contrast-${label}.pdf`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% compare contrast ${label}\n`);
  const uploaded = await user.client.storage
    .from("source-pdfs")
    .upload(storagePath, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (uploaded.error) throw new Error(`Storage upload failed: ${uploaded.error.message}`);
  await requireData(
    user.client.rpc("register_pdf_document", {
      p_document_id: documentId,
      p_course_id: course.id,
      p_filename: `compare-contrast-${label}.pdf`,
      p_storage_path: storagePath,
      p_mime_type: "application/pdf",
      p_file_size: bytes.byteLength,
    }),
    "document",
  );
  await requireData(
    user.client
      .from("documents")
      .update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" })
      .eq("id", documentId)
      .select("id")
      .single(),
    "document completion",
  );
  const excerpt =
    "喘息とCOPDを比較する。共通点として機序は気流制限である。症状では喘息は変動性で発作時に変動するが、COPDは持続性で異なる。一方、治療では喘息は吸入ステロイド、COPDは気管支拡張薬で異なる。";
  const chunk = await requireData(
    user.client
      .from("document_chunks")
      .insert({
        document_id: documentId,
        page_start: 1,
        page_end: 1,
        heading_path: ["呼吸器", "鑑別"],
        raw_content: excerpt,
        normalized_content: excerpt,
        metadata: {},
      })
      .select("id")
      .single(),
    "chunk",
  );
  const knowledge = await requireData(
    user.client
      .from("knowledge_items")
      .insert({
        course_id: course.id,
        title: `喘息とCOPD ${label}`,
        description: excerpt,
        category: "mechanism",
        importance: "important",
        estimated_difficulty: 0.5,
        ai_confidence: 1,
        source_document_id: documentId,
        source_page_start: 1,
        source_page_end: 1,
        source_excerpt: excerpt,
        source_chunk_ids: [chunk.id],
        hierarchy_level: "concept",
        hierarchy_path: ["呼吸器", "鑑別"],
        normalized_title: `asthma-copd-${label}`,
        status: "approved",
        provider_item_key: `compare-contrast-${label}`,
      })
      .select("id")
      .single(),
    "knowledge",
  );
  const term = await requireData(
    user.client
      .from("medical_taxonomy_terms")
      .select("id")
      .eq("dimension", "knowledge_kind")
      .eq("code", "differential_diagnosis")
      .single(),
    "taxonomy term",
  );
  await requireData(
    user.client.rpc("upsert_own_medical_taxonomy_assignment", {
      p_knowledge_item_id: knowledge.id,
      p_taxonomy_term_id: term.id,
      p_assignment_role: "primary",
      p_replace_primary: true,
    }),
    "taxonomy",
  );

  const objects = [];
  for (const mode of modes) {
    const shape = comparisonShape(mode);
    const object = await requireData(
      user.client
        .from("learning_objects")
        .insert({
          knowledge_item_id: knowledge.id,
          type: "compare_contrast",
          schema_version: "compare-contrast-v1",
          comparison_mode: mode,
          subject_a: "喘息",
          subject_b: "COPD",
          comparison_axes: shape.axes,
          expected_similarities: shape.similarities,
          expected_differences: shape.differences,
          generation_provenance: {
            schemaVersion: "generation-provenance-v1",
            providerId: "fake",
            modelId: "fake-v1",
            promptVersion: "learning-object-compare-contrast-v1",
            routerVersion: "question-router-v3",
            routeDecisionId: null,
          },
          prompt: shape.prompt,
          answer: shape.answer,
          accepted_answers: [],
          explanation: "二つの対象を同じ根拠と軸で比較する。",
          hint: null,
          misconception: null,
          importance: "important",
          estimated_difficulty: 0.5,
          ai_confidence: 1,
          validation_status: "valid",
          validation_issues: [],
          source_document_id: documentId,
          source_page_start: 1,
          source_page_end: 1,
          source_excerpt: excerpt,
          source_chunk_ids: [chunk.id],
          status: "approved",
          user_edited: false,
          user_confirmed: true,
          provider_item_key: `cc-${label}-${mode}`,
          normalized_prompt: `ccprompt${label}${mode}`,
          normalized_answer: shape.answer,
          is_regeneration_candidate: false,
        })
        .select("id")
        .single(),
      `Compare/Contrast ${mode}`,
    );
    await requireData(
      user.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }),
      `Grounding ${mode}`,
    );
    const decision = await requireData(
      user.client
        .from("question_route_decisions")
        .insert({
          user_id: user.id,
          course_id: course.id,
          knowledge_item_id: knowledge.id,
          router_version: "question-router-v3",
          selected_question_type: "compare_contrast",
          alternative_question_types: ["atomic_qa", "cloze"],
          routing_reason_codes: ["comparison_relationship_supported", `${mode}_preferred`],
          taxonomy_version_snapshot: "medical-v1",
          used_taxonomy: true,
          used_fallback: false,
          requires_human_review: false,
          generation_preference_snapshot: "balanced",
          exam_type_snapshot: "cbt",
          manual_override: null,
          comparison_mode: mode,
          comparison_subjects: { subjectA: "喘息", subjectB: "COPD" },
          comparison_axes: shape.axes,
          duplicate_action: null,
          existing_learning_object_id: null,
          decision_status: "generation_completed",
          learning_object_ids: [object.id],
        })
        .select("id")
        .single(),
      `route decision ${mode}`,
    );
    objects.push({ id: object.id, decisionId: decision.id, mode, shape });
  }
  return {
    courseId: course.id,
    profileVersion: profile.profile_version,
    documentId,
    chunkId: chunk.id,
    knowledgeId: knowledge.id,
    objects,
    storagePath,
  };
}

function comparisonShape(mode) {
  const differences = [
    { axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" },
    { axis: "treatment", subjectAFeature: "吸入ステロイド", subjectBFeature: "気管支拡張薬" },
  ];
  if (mode === "similarities_and_differences") {
    return {
      axes: ["mechanism", "symptoms", "treatment"],
      similarities: [{ axis: "mechanism", sharedFeature: "気流制限" }],
      differences,
      prompt: "喘息とCOPDを、共通点・症状・治療の三軸で比較してください。",
      answer: "共通点として機序は気流制限である。症状では喘息は変動性で発作時に変動するが、COPDは持続性で異なる。",
    };
  }
  if (mode === "choose_distinguishing_feature") {
    return {
      axes: ["symptoms", "treatment"],
      similarities: [],
      differences,
      prompt: "症状軸で喘息をCOPDから区別する特徴は何ですか。",
      answer: "変動性",
    };
  }
  return {
    axes: ["symptoms", "treatment"],
    similarities: [],
    differences,
    prompt: "喘息とCOPDの症状と治療の違いを述べてください。",
    answer: "症状では喘息は変動性で発作時に変動するが、COPDは持続性で異なる。",
  };
}

async function verifyOwner(user, fixture) {
  for (const expected of fixture.objects) {
    const object = await requireData(
      user.client
        .from("learning_objects")
        .select("type, schema_version, comparison_mode, subject_a, subject_b, comparison_axes, expected_similarities, expected_differences, grounding_status, grounding_flags, status")
        .eq("id", expected.id)
        .single(),
      "own comparison",
    );
    assert(
      object.type === "compare_contrast" &&
        object.schema_version === "compare-contrast-v1" &&
        object.comparison_mode === expected.mode &&
        object.subject_a === "喘息" &&
        object.subject_b === "COPD" &&
        object.grounding_status === "grounded" &&
        object.grounding_flags.length === 0 &&
        object.status === "approved",
      `owner ${expected.mode} must be approved and grounded`,
    );
    const decision = await requireData(
      user.client
        .from("question_route_decisions")
        .select("router_version, comparison_mode, comparison_subjects, comparison_axes")
        .eq("id", expected.decisionId)
        .single(),
      "own route decision",
    );
    assert(
      decision.router_version === "question-router-v3" &&
        decision.comparison_mode === expected.mode &&
        decision.comparison_subjects.subjectA === "喘息" &&
        decision.comparison_subjects.subjectB === "COPD",
      "v3 route snapshot must retain the mode and both subjects",
    );
  }
  const signed = await user.client.storage.from("source-pdfs").createSignedUrl(fixture.storagePath, 60);
  assert(!signed.error && typeof signed.data.signedUrl === "string", "owner signed URL must succeed");
  const duplicateAxes = await user.client.from("question_route_decisions").insert(
    comparisonRouteInput(user.id, fixture, { comparison_axes: ["symptoms", "symptoms"] }),
  );
  assert(Boolean(duplicateAxes.error), "duplicate comparison route axes must fail");
  const identicalSubjects = await user.client.from("question_route_decisions").insert(
    comparisonRouteInput(user.id, fixture, { comparison_subjects: { subjectA: "喘息", subjectB: "喘息" } }),
  );
  assert(Boolean(identicalSubjects.error), "identical comparison route subjects must fail");
}

async function verifyCrossUser(owner, ownerFixture, actor, actorFixture) {
  const foreign = ownerFixture.objects[0];
  const hidden = await actor.client.from("learning_objects").select("id").eq("id", foreign.id);
  assert(!hidden.error && hidden.data.length === 0, "foreign comparison must be invisible");
  const changed = await actor.client
    .from("learning_objects")
    .update({ status: "hidden" })
    .eq("id", foreign.id)
    .select("id");
  assert(!changed.error && changed.data.length === 0, "foreign comparison must not be updateable");
  const deleted = await actor.client.from("learning_objects").delete().eq("id", foreign.id).select("id");
  assert(!deleted.error && deleted.data.length === 0, "foreign comparison must not be deletable");
  const grounding = await actor.client.rpc("revalidate_learning_object_grounding", {
    p_learning_object_id: foreign.id,
  });
  assert(Boolean(grounding.error), "foreign Grounding RPC must fail");
  const feedback = await actor.client.rpc("toggle_learning_object_feedback", {
    p_learning_object_id: foreign.id,
    p_feedback_type: "good_question",
    p_optional_comment: "",
    p_source_context: "answer_reveal",
    p_study_session_id: null,
    p_review_log_id: null,
  });
  assert(Boolean(feedback.error), "foreign Feedback RPC must fail");
  const session = await actor.client.rpc("create_study_session", {
    p_course_id: actorFixture.courseId,
    p_mode: "minutes_5",
    p_session_type: "new",
    p_planned_minutes: 5,
    p_timezone: "Asia/Tokyo",
    p_learning_object_ids: [foreign.id],
  });
  assert(Boolean(session.error), "foreign comparison must not enter a study session");
  const signed = await actor.client.storage.from("source-pdfs").createSignedUrl(ownerFixture.storagePath, 60);
  assert(Boolean(signed.error), "foreign signed URL must fail");
  const shape = comparisonShape("differences_only");
  const mixedSource = await actor.client.from("learning_objects").insert({
    knowledge_item_id: actorFixture.knowledgeId,
    type: "compare_contrast",
    schema_version: "compare-contrast-v1",
    comparison_mode: "differences_only",
    subject_a: "喘息",
    subject_b: "COPD",
    comparison_axes: shape.axes,
    expected_similarities: shape.similarities,
    expected_differences: shape.differences,
    generation_provenance: {
      schemaVersion: "generation-provenance-v1",
      providerId: "fake",
      modelId: "fake-v1",
      promptVersion: "learning-object-compare-contrast-v1",
      routerVersion: "question-router-v3",
      routeDecisionId: null,
    },
    prompt: shape.prompt,
    answer: shape.answer,
    accepted_answers: [],
    explanation: "foreign provenance rejection fixture",
    importance: "important",
    estimated_difficulty: 0.5,
    ai_confidence: 1,
    validation_status: "valid",
    validation_issues: [],
    source_document_id: ownerFixture.documentId,
    source_page_start: 1,
    source_page_end: 1,
    source_excerpt: "foreign",
    source_chunk_ids: [ownerFixture.chunkId],
    status: "draft",
    user_edited: false,
    user_confirmed: false,
    provider_item_key: `forged-${randomUUID()}`,
    normalized_prompt: `forged-${randomUUID()}`,
    normalized_answer: shape.answer,
    is_regeneration_candidate: false,
  });
  assert(Boolean(mixedSource.error), "foreign document/chunk provenance must not enter an owned comparison");
  const forgedRoute = await actor.client.from("question_route_decisions").insert(
    comparisonRouteInput(owner.id, actorFixture),
  );
  assert(Boolean(forgedRoute.error), "route decision user_id forgery must fail");
  const foreignDecision = await actor.client
    .from("question_route_decisions")
    .select("id")
    .eq("id", foreign.decisionId);
  assert(!foreignDecision.error && foreignDecision.data.length === 0, "foreign route snapshot must be invisible");
}

async function verifyEditAndRevalidate(user, fixture) {
  const target = fixture.objects.find((object) => object.mode === "differences_only");
  if (!target) throw new Error("Editable comparison fixture is missing");
  const editedDifferences = target.shape.differences.map((point) =>
    point.axis === "symptoms" ? { ...point, subjectAFeature: "発作時に変動する" } : point,
  );
  const edited = await requireData(
    user.client
      .from("learning_objects")
      .update({ expected_differences: editedDifferences, explanation: "同一軸で比較した根拠を再確認した。" })
      .eq("id", target.id)
      .select("status, grounding_status, grounding_checked_at, user_edited")
      .single(),
    "comparison edit",
  );
  assert(edited.status === "needs_review" && edited.grounding_checked_at === null && edited.user_edited, "editing must invalidate approval and grounding");
  const revisions = await requireData(
    user.client.from("learning_object_revisions").select("id").eq("learning_object_id", target.id),
    "comparison revisions",
  );
  assert(revisions.length >= 1, "comparison edit must create a revision");
  await requireData(
    user.client
      .from("learning_objects")
      .update({ status: "approved", validation_status: "valid", validation_issues: [], user_confirmed: true })
      .eq("id", target.id)
      .select("id")
      .single(),
    "comparison reapproval",
  );
  const revalidated = await requireData(
    user.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: target.id }),
    "comparison revalidation",
  );
  assert(revalidated.groundingStatus === "grounded", "supported comparison edit must be re-grounded");
}

async function verifyStudyFsrsPrescriptionAndFeedback(user, fixture) {
  const object = fixture.objects.find((candidate) => candidate.mode === "choose_distinguishing_feature");
  if (!object) throw new Error("Study comparison fixture is missing");
  const prescription = await requireData(
    user.client.rpc("save_study_prescription", prescriptionInput(fixture, object.id)),
    "prescription",
  );
  const started = await requireData(
    user.client.rpc("start_study_prescription", { p_prescription_id: prescription.prescriptionId }),
    "prescription start",
  );
  const item = await requireData(
    user.client.from("study_session_items").select("id").eq("study_session_id", started.sessionId).single(),
    "session item",
  );
  const reviewedAt = new Date().toISOString();
  const nextDueAt = new Date(Date.now() + 86_400_000).toISOString();
  const review = await requireData(
    user.client.rpc("record_study_review", {
      p_session_id: started.sessionId,
      p_session_item_id: item.id,
      p_learning_object_id: object.id,
      p_rating: "good",
      p_user_answer: "変動性",
      p_automatic_judgement: true,
      p_user_corrected_judgement: null,
      p_response_time_ms: 8_000,
      p_confidence_level: 4,
      p_hint_used: false,
      p_idempotency_key: randomUUID(),
      p_reviewed_at: reviewedAt,
      p_next_card: {
        fsrsState: "learning",
        dueAt: nextDueAt,
        stability: 1,
        difficulty: 5,
        lastReviewedAt: reviewedAt,
        scheduledDays: 1,
        elapsedDays: 0,
        learningSteps: 0,
        reps: 1,
        lapses: 0,
      },
      p_retrievability: 0.9,
    }),
    "Compare/Contrast review",
  );
  const log = await requireData(
    user.client
      .from("review_logs")
      .select("id, learning_object_id, learning_object_type_snapshot, rating, response_time_ms")
      .eq("learning_object_id", object.id)
      .single(),
    "review log",
  );
  const state = await requireData(
    user.client
      .from("review_states")
      .select("review_count, due_at, stability, difficulty")
      .eq("learning_object_id", object.id)
      .single(),
    "review state",
  );
  const planItem = await requireData(
    user.client
      .from("study_prescription_items")
      .select("completed_at")
      .eq("prescription_id", prescription.prescriptionId)
      .single(),
    "prescription item",
  );
  assert(
    review.reviewLogId === log.id &&
      log.learning_object_type_snapshot === "compare_contrast" &&
      log.rating === "good" &&
      log.response_time_ms === 8000 &&
      state.review_count === 1 &&
      state.stability > 0 &&
      state.difficulty > 0 &&
      planItem.completed_at !== null,
    "Compare/Contrast review must update FSRS and prescription state",
  );
  const feedback = await requireData(
    user.client.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: object.id,
      p_feedback_type: "good_question",
      p_optional_comment: "",
      p_source_context: "answer_reveal",
      p_study_session_id: started.sessionId,
      p_review_log_id: log.id,
    }),
    "comparison feedback",
  );
  assert(feedback.active === true, "Compare/Contrast feedback must be stored");
  return { objectId: object.id, reviewLogId: log.id, sessionId: started.sessionId };
}

async function verifyMetricsAndEventIsolation(owner, other, fixture, review) {
  await requireData(
    owner.client.rpc(
      "record_product_event",
      eventPayload({
        p_course_id: fixture.courseId,
        p_knowledge_item_id: fixture.knowledgeId,
        p_learning_object_id: review.objectId,
        p_properties: {
          router_version: "question-router-v3",
          selected_question_type: "compare_contrast",
          reason_code: "comparison_relationship_supported",
          used_taxonomy: true,
          used_fallback: false,
          generation_count: 1,
        },
      }),
    ),
    "comparison product event",
  );
  const failed = await other.client.rpc(
    "record_product_event",
    eventPayload({
      p_course_id: fixture.courseId,
      p_knowledge_item_id: fixture.knowledgeId,
      p_learning_object_id: review.objectId,
      p_properties: {
        router_version: "question-router-v3",
        selected_question_type: "compare_contrast",
        reason_code: "comparison_relationship_supported",
        used_taxonomy: true,
        used_fallback: false,
        generation_count: 1,
      },
    }),
  );
  assert(Boolean(failed.error), "foreign Product Event must fail");
  const retained = await requireData(
    owner.client
      .from("learning_objects")
      .select("status, grounding_status")
      .eq("id", review.objectId)
      .single(),
    "retained comparison",
  );
  assert(retained.status === "approved" && retained.grounding_status === "grounded", "event failure must be isolated");
  const retention = await requireData(owner.client.rpc("get_own_retention_metrics"), "dashboard retention");
  assert(typeof retention === "object" && retention !== null, "dashboard retention RPC must include the comparison review");
  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const metrics = await requireData(
    admin.rpc("get_product_metric_summary", {
      p_start: new Date(Date.now() - 3_600_000).toISOString(),
      p_end: new Date(Date.now() + 3_600_000).toISOString(),
    }),
    "product metrics",
  );
  const typeRecall = Array.isArray(metrics.questionTypeRecall) ? metrics.questionTypeRecall : [];
  assert(typeRecall.some((entry) => entry.questionType === "compare_contrast"), "metrics must preserve compare_contrast type");
}

function prescriptionInput(fixture, learningObjectId) {
  const date = new Date().toISOString().slice(0, 10);
  return {
    p_course_id: fixture.courseId,
    p_prescription_date: date,
    p_timezone: "Asia/Tokyo",
    p_profile_version: fixture.profileVersion,
    p_algorithm_version: "p6-p1-04-local",
    p_input_fingerprint: `cc-${randomUUID()}`,
    p_plan_status: "on_track",
    p_exam_date: null,
    p_days_until_exam: null,
    p_daily_study_minutes: 10,
    p_estimated_minutes: 2,
    p_estimated_seconds: 90,
    p_available_seconds: 600,
    p_due_count: 0,
    p_overdue_count: 0,
    p_new_count: 1,
    p_deferred_due_count: 0,
    p_priority_topics: [{ chapter: "呼吸器", itemCount: 1 }],
    p_seven_day_forecast: Array.from({ length: 7 }, (_, index) => ({
      date: new Date(Date.now() + index * 86_400_000).toISOString().slice(0, 10),
      dueReviewCount: 0,
      estimatedReviewMinutes: 0,
      expectedNewCount: 0,
      expectedTotalMinutes: 0,
      isApproximation: false,
    })),
    p_items: [
      {
        learning_object_id: learningObjectId,
        queue_type: "new_learning",
        queue_order: 1,
        estimated_seconds: 90,
        reason_codes: ["important", "new_item_needed"],
        due_at_snapshot: null,
        overdue_seconds_snapshot: 0,
        importance_snapshot: "important",
        knowledge_item_id: fixture.knowledgeId,
        chapter_snapshot: "呼吸器",
        is_new: true,
      },
    ],
  };
}

function comparisonRouteInput(userId, fixture, overrides = {}) {
  return {
    user_id: userId,
    course_id: fixture.courseId,
    knowledge_item_id: fixture.knowledgeId,
    router_version: "question-router-v3",
    selected_question_type: "compare_contrast",
    alternative_question_types: [],
    routing_reason_codes: ["comparison_relationship_supported"],
    taxonomy_version_snapshot: "medical-v1",
    used_taxonomy: true,
    used_fallback: false,
    requires_human_review: false,
    generation_preference_snapshot: "balanced",
    exam_type_snapshot: "cbt",
    manual_override: null,
    comparison_mode: "differences_only",
    comparison_subjects: { subjectA: "喘息", subjectB: "COPD" },
    comparison_axes: ["symptoms", "treatment"],
    decision_status: "routed",
    learning_object_ids: [],
    ...overrides,
  };
}

function eventPayload(overrides = {}) {
  return {
    p_event_name: "learning_object_generation_completed",
    p_event_version: 1,
    p_occurred_at: new Date().toISOString(),
    p_source: "route_handler",
    p_route_key: "learning_object_list",
    p_course_id: null,
    p_document_id: null,
    p_knowledge_item_id: null,
    p_learning_object_id: null,
    p_prescription_id: null,
    p_study_session_id: null,
    p_review_log_id: null,
    p_feedback_id: null,
    p_idempotency_key: `cc:${randomUUID()}`,
    p_properties: {},
    p_app_version: null,
    ...overrides,
  };
}

async function testUser(label) {
  const email = `p6-p1-04-${label}-${randomUUID()}@example.test`;
  const password = `P6-${randomUUID()}-aA1!`;
  const authOptions = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, authOptions);
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) {
    const category = created.error ? `${created.error.code ?? "unknown"}/${created.error.status ?? "unknown"}` : "missing-user";
    throw new Error(`Local test user creation failed (${category})`);
  }
  const client = createClient(status.API_URL, status.ANON_KEY, authOptions);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.user || !signedIn.data.session) {
    throw new Error("Local test user sign-in failed");
  }
  return { client, id: signedIn.data.user.id };
}

async function requireData(operation, label) {
  const result = await operation;
  if (result.error) throw new Error(`${label} failed: ${result.error.message}`);
  if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`);
  return result.data;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
