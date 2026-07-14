import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = localStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string" || typeof status.SERVICE_ROLE_KEY !== "string") {
  throw new Error("Local Supabase credentials are unavailable");
}
const userA = await testUser("a");
const userB = await testUser("b");
const fixtureA = await createFixture(userA, "a", "cause_to_effect");
const fixtureB = await createFixture(userB, "b", "effect_to_cause");
await verifyOwner(userA, fixtureA);
await verifyOwner(userB, fixtureB);
await verifyCrossUser(userA, fixtureA, userB, fixtureB);
await verifyCrossUser(userB, fixtureB, userA, fixtureA);
await verifyStudyFsrsPrescription(userA, fixtureA);
await verifyEventIsolation(userA, userB, fixtureA);
console.log("P6-P1-03 local Supabase verification passed: Fresh Cause/Effect schema, both directions, Grounding, approval, bidirectional RLS/RPC/Storage, study/FSRS/prescription sync, and Product Event failure isolation.");

function localStatus() {
  const cli = new URL("../node_modules/supabase/dist/supabase.js", import.meta.url);
  return JSON.parse(execFileSync(process.execPath, [cli.pathname, "status", "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

async function createFixture(user, label, direction) {
  const course = await requireData(user.client.from("courses").insert({ user_id: user.id, title: `Cause Effect ${label}`, learning_mode: "medicine", status: "active" }).select("id").single(), "course");
  const profile = await requireData(user.client.from("course_study_profiles").insert({ course_id: course.id, user_id: user.id, learning_mode: "medicine", exam_type: "cbt", learner_level: "intermediate", daily_study_minutes: 10, goal: "", generation_preference: "balanced" }).select("profile_version").single(), "profile");
  const documentId = randomUUID();
  const storagePath = `${user.id}/${course.id}/${documentId}/cause-effect-${label}.pdf`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% cause effect ${label}\n`);
  const uploaded = await user.client.storage.from("source-pdfs").upload(storagePath, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (uploaded.error) throw new Error(`Storage upload failed: ${uploaded.error.message}`);
  await requireData(user.client.rpc("register_pdf_document", { p_document_id: documentId, p_course_id: course.id, p_filename: `cause-effect-${label}.pdf`, p_storage_path: storagePath, p_mime_type: "application/pdf", p_file_size: bytes.byteLength }), "document");
  await requireData(user.client.from("documents").update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" }).eq("id", documentId).select("id").single(), "document completion");
  const excerpt = "後負荷が増加すると、一回拍出量が減少する。";
  const chunk = await requireData(user.client.from("document_chunks").insert({ document_id: documentId, page_start: 1, page_end: 1, heading_path: ["循環"], raw_content: excerpt, normalized_content: excerpt, metadata: {} }).select("id").single(), "chunk");
  const knowledge = await requireData(user.client.from("knowledge_items").insert({ course_id: course.id, title: `後負荷 ${label}`, description: excerpt, category: "mechanism", importance: "important", estimated_difficulty: 0.5, ai_confidence: 1, source_document_id: documentId, source_page_start: 1, source_page_end: 1, source_excerpt: excerpt, source_chunk_ids: [chunk.id], hierarchy_level: "concept", hierarchy_path: ["循環"], normalized_title: `cause-effect-${label}`, status: "approved", provider_item_key: `cause-effect-${label}` }).select("id").single(), "knowledge");
  const term = await requireData(user.client.from("medical_taxonomy_terms").select("id").eq("dimension", "knowledge_kind").eq("code", "mechanism_pathophysiology").single(), "taxonomy term");
  await requireData(user.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: knowledge.id, p_taxonomy_term_id: term.id, p_assignment_role: "primary", p_replace_primary: true }), "taxonomy");
  const answer = direction === "cause_to_effect" ? "一回拍出量が減少する" : "後負荷が増加する";
  const prompt = direction === "cause_to_effect" ? "後負荷が増加すると何が起こりますか。" : "一回拍出量が減少する原因は何ですか。";
  const object = await requireData(user.client.from("learning_objects").insert({
    knowledge_item_id: knowledge.id, type: "cause_effect", schema_version: "cause-effect-v1", cause_effect_direction: direction,
    cause: "後負荷が増加する", effect: "一回拍出量が減少する", generation_provenance: { schemaVersion: "generation-provenance-v1", providerId: "fake", modelId: "fake-v1", promptVersion: "learning-object-cause-effect-v1", routerVersion: "question-router-v2", routeDecisionId: null },
    prompt, answer, accepted_answers: [], explanation: "根拠文章が一つの因果関係を示す。", hint: null, misconception: null,
    importance: "important", estimated_difficulty: 0.5, ai_confidence: 1, validation_status: "valid", validation_issues: [],
    source_document_id: documentId, source_page_start: 1, source_page_end: 1, source_excerpt: excerpt, source_chunk_ids: [chunk.id],
    status: "approved", user_edited: false, user_confirmed: true, provider_item_key: `ce-${label}`, normalized_prompt: `ceprompt${label}`, normalized_answer: answer, is_regeneration_candidate: false,
  }).select("id").single(), "cause effect object");
  await requireData(user.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }), "grounding");
  const decision = await requireData(user.client.from("question_route_decisions").insert({ user_id: user.id, course_id: course.id, knowledge_item_id: knowledge.id, router_version: "question-router-v2", selected_question_type: "cause_effect", alternative_question_types: ["atomic_qa", "cloze"], routing_reason_codes: ["causal_relationship_supported", direction === "cause_to_effect" ? "cause_to_effect_preferred" : "effect_to_cause_preferred"], taxonomy_version_snapshot: "medical-v1", used_taxonomy: true, used_fallback: false, requires_human_review: false, generation_preference_snapshot: "balanced", exam_type_snapshot: "cbt", manual_override: null, cause_effect_direction: direction, duplicate_action: null, existing_learning_object_id: null, decision_status: "generation_completed", learning_object_ids: [object.id] }).select("id").single(), "route decision");
  return { courseId: course.id, profileVersion: profile.profile_version, documentId, chunkId: chunk.id, knowledgeId: knowledge.id, objectId: object.id, decisionId: decision.id, storagePath, direction };
}

async function verifyOwner(user, fixture) {
  const object = await requireData(user.client.from("learning_objects").select("type, cause_effect_direction, cause, effect, grounding_status, grounding_flags, status").eq("id", fixture.objectId).single(), "own object");
  assert(object.type === "cause_effect" && object.cause_effect_direction === fixture.direction && object.grounding_status === "grounded" && object.status === "approved", "owner Cause/Effect must be approved and grounded");
  const decision = await requireData(user.client.from("question_route_decisions").select("router_version, cause_effect_direction").eq("id", fixture.decisionId).single(), "own decision");
  assert(decision.router_version === "question-router-v2" && decision.cause_effect_direction === fixture.direction, "v2 route snapshot must retain direction");
  const signed = await user.client.storage.from("source-pdfs").createSignedUrl(fixture.storagePath, 60);
  assert(!signed.error && typeof signed.data.signedUrl === "string", "owner signed URL must succeed");
}

async function verifyCrossUser(owner, ownerFixture, actor, actorFixture) {
  const hidden = await actor.client.from("learning_objects").select("id").eq("id", ownerFixture.objectId);
  assert(!hidden.error && hidden.data.length === 0, "foreign Cause/Effect must be invisible");
  const changed = await actor.client.from("learning_objects").update({ status: "hidden" }).eq("id", ownerFixture.objectId).select("id");
  assert(!changed.error && changed.data.length === 0, "foreign Cause/Effect must not be updateable");
  const grounding = await actor.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: ownerFixture.objectId });
  assert(Boolean(grounding.error), "foreign Grounding RPC must fail");
  const session = await actor.client.rpc("create_study_session", { p_course_id: actorFixture.courseId, p_mode: "minutes_5", p_session_type: "new", p_planned_minutes: 5, p_timezone: "Asia/Tokyo", p_learning_object_ids: [ownerFixture.objectId] });
  assert(Boolean(session.error), "foreign Cause/Effect must not enter a study session");
  const signed = await actor.client.storage.from("source-pdfs").createSignedUrl(ownerFixture.storagePath, 60);
  assert(Boolean(signed.error), "foreign signed URL must fail");
  const mixed = await actor.client.from("learning_objects").insert({ knowledge_item_id: actorFixture.knowledgeId, type: "cause_effect", schema_version: "cause-effect-v1", cause_effect_direction: "cause_to_effect", cause: "後負荷が増加する", effect: "一回拍出量が減少する", generation_provenance: { schemaVersion: "generation-provenance-v1", providerId: "fake", modelId: "fake-v1", promptVersion: "learning-object-cause-effect-v1", routerVersion: "question-router-v2", routeDecisionId: null }, prompt: "何が起こるか", answer: "一回拍出量が減少する", accepted_answers: [], explanation: "test", importance: "important", estimated_difficulty: 0.5, ai_confidence: 1, validation_status: "valid", source_document_id: ownerFixture.documentId, source_page_start: 1, source_page_end: 1, source_excerpt: "後負荷が増加すると、一回拍出量が減少する。", source_chunk_ids: [ownerFixture.chunkId], status: "draft", provider_item_key: `forged-${randomUUID()}`, normalized_prompt: "forged", normalized_answer: "forged", validation_issues: [], user_confirmed: false, user_edited: false, is_regeneration_candidate: false });
  assert(Boolean(mixed.error), "foreign PDF/chunk provenance must not be mixed into an owned Cause/Effect");
}

async function verifyStudyFsrsPrescription(user, fixture) {
  const prescription = await requireData(user.client.rpc("save_study_prescription", prescriptionInput(fixture)), "prescription");
  const started = await requireData(user.client.rpc("start_study_prescription", { p_prescription_id: prescription.prescriptionId }), "prescription start");
  const item = await requireData(user.client.from("study_session_items").select("id").eq("study_session_id", started.sessionId).single(), "session item");
  const reviewedAt = new Date().toISOString();
  await requireData(user.client.rpc("record_study_review", { p_session_id: started.sessionId, p_session_item_id: item.id, p_learning_object_id: fixture.objectId, p_rating: "good", p_user_answer: "一回拍出量が減少する", p_automatic_judgement: true, p_user_corrected_judgement: null, p_response_time_ms: 8_000, p_confidence_level: 4, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: reviewedAt, p_next_card: { fsrsState: "learning", dueAt: new Date(Date.now() + 86_400_000).toISOString(), stability: 1, difficulty: 5, lastReviewedAt: reviewedAt, scheduledDays: 1, elapsedDays: 0, learningSteps: 0, reps: 1, lapses: 0 }, p_retrievability: 0.9 }), "Cause/Effect review");
  const log = await requireData(user.client.from("review_logs").select("learning_object_id, rating, response_time_ms").eq("learning_object_id", fixture.objectId).single(), "review log");
  const state = await requireData(user.client.from("review_states").select("review_count, due_at, stability, difficulty").eq("learning_object_id", fixture.objectId).single(), "review state");
  const planItem = await requireData(user.client.from("study_prescription_items").select("completed_at").eq("prescription_id", prescription.prescriptionId).single(), "prescription item");
  assert(log.rating === "good" && log.response_time_ms === 8000 && state.review_count === 1 && state.stability > 0 && state.difficulty > 0 && planItem.completed_at !== null, "Cause/Effect review must update FSRS and prescription state");
}

async function verifyEventIsolation(owner, other, fixture) {
  await requireData(owner.client.rpc("record_product_event", eventPayload({ p_event_name: "learning_object_generation_completed", p_course_id: fixture.courseId, p_knowledge_item_id: fixture.knowledgeId, p_learning_object_id: fixture.objectId, p_properties: { router_version: "question-router-v2", selected_question_type: "cause_effect", reason_code: "causal_relationship_supported", used_taxonomy: true, used_fallback: false, generation_count: 1 } })), "event");
  const failed = await other.client.rpc("record_product_event", eventPayload({ p_event_name: "learning_object_generation_completed", p_course_id: fixture.courseId, p_knowledge_item_id: fixture.knowledgeId, p_learning_object_id: fixture.objectId, p_properties: { router_version: "question-router-v2", selected_question_type: "cause_effect", reason_code: "causal_relationship_supported", used_taxonomy: true, used_fallback: false, generation_count: 1 } }));
  assert(Boolean(failed.error), "foreign Product Event must fail");
  const retained = await requireData(owner.client.from("learning_objects").select("status, grounding_status").eq("id", fixture.objectId).single(), "retained object");
  assert(retained.status === "approved" && retained.grounding_status === "grounded", "event failure must not affect generation/approval/review state");
}

function prescriptionInput(fixture) { const date = new Date().toISOString().slice(0, 10); return { p_course_id: fixture.courseId, p_prescription_date: date, p_timezone: "Asia/Tokyo", p_profile_version: fixture.profileVersion, p_algorithm_version: "p6-p1-03-local", p_input_fingerprint: `ce-${randomUUID()}`, p_plan_status: "on_track", p_exam_date: null, p_days_until_exam: null, p_daily_study_minutes: 10, p_estimated_minutes: 2, p_estimated_seconds: 75, p_available_seconds: 600, p_due_count: 0, p_overdue_count: 0, p_new_count: 1, p_deferred_due_count: 0, p_priority_topics: [{ chapter: "循環", itemCount: 1 }], p_seven_day_forecast: Array.from({ length: 7 }, (_, index) => ({ date: new Date(Date.now() + index * 86_400_000).toISOString().slice(0, 10), dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: false })), p_items: [{ learning_object_id: fixture.objectId, queue_type: "new_learning", queue_order: 1, estimated_seconds: 75, reason_codes: ["important", "new_item_needed"], due_at_snapshot: null, overdue_seconds_snapshot: 0, importance_snapshot: "important", knowledge_item_id: fixture.knowledgeId, chapter_snapshot: "循環", is_new: true }] }; }
function eventPayload(overrides = {}) { return { p_event_name: "learning_object_generation_completed", p_event_version: 1, p_occurred_at: new Date().toISOString(), p_source: "route_handler", p_route_key: "learning_object_list", p_course_id: null, p_document_id: null, p_knowledge_item_id: null, p_learning_object_id: null, p_prescription_id: null, p_study_session_id: null, p_review_log_id: null, p_feedback_id: null, p_idempotency_key: `ce:${randomUUID()}`, p_properties: {}, p_app_version: null, ...overrides }; }
async function testUser(label) {
  const email = `p6-p1-03-${label}-${randomUUID()}@example.test`;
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
  if (signedIn.error || !signedIn.data.user || !signedIn.data.session) throw new Error("Local test user sign-in failed");
  return { client, id: signedIn.data.user.id };
}
async function requireData(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
