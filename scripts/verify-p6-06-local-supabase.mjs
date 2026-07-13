import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const repositoryRoot = new URL("../", import.meta.url);
const status = readLocalStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string") throw new Error("Local Supabase API URL or anon key is unavailable");

await verifyProductEventPrivacyAndOwnership();
console.log("P6-06 local Supabase verification passed: Product Event RLS/RPC ownership, idempotency, privacy rejection, activation, retention snapshots, and failure isolation.");

function readLocalStatus() {
  const output = execFileSync("npx", ["supabase", "status", "--output", "json"], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const parsed = JSON.parse(output);
  if (!parsed || typeof parsed !== "object") throw new Error("Local Supabase status is invalid");
  return parsed;
}

async function verifyProductEventPrivacyAndOwnership() {
  const owner = await createTestUser("owner");
  const other = await createTestUser("other");
  const fixture = await createFixture(owner);

  const first = await event(owner.client, { p_event_name: "dashboard_viewed", p_route_key: "dashboard", p_course_id: fixture.course.id, p_idempotency_key: "dashboard_viewed:fixture" });
  const duplicate = await event(owner.client, { p_event_name: "dashboard_viewed", p_route_key: "dashboard", p_course_id: fixture.course.id, p_idempotency_key: "dashboard_viewed:fixture" });
  assert(first.inserted === true && duplicate.inserted === false && first.id === duplicate.id, "same user/event/key must be idempotent");
  const ownEvents = await requireData(owner.client.from("product_events").select("id, event_name, user_id, properties").eq("id", first.id), "owner event select");
  assert(ownEvents.length === 1 && ownEvents[0].user_id === owner.id, "owner may read only their own event");

  const directInsert = await owner.client.from("product_events").insert({ user_id: owner.id, event_name: "dashboard_viewed", event_version: 1, occurred_at: new Date().toISOString(), source: "client_interaction", route_key: "dashboard", idempotency_key: "forged-direct", properties: {} });
  assert(Boolean(directInsert.error), "direct client event insert must be denied");
  const directUpdate = await owner.client.from("product_events").update({ route_key: "upload" }).eq("id", first.id);
  const directDelete = await owner.client.from("product_events").delete().eq("id", first.id);
  assert(Boolean(directUpdate.error) && Boolean(directDelete.error), "direct client event update/delete must be denied");

  const crossRead = await other.client.from("product_events").select("id").eq("id", first.id);
  assert(!crossRead.error && crossRead.data.length === 0, "other user may not read owner events");
  for (const [field, value] of Object.entries({
    p_course_id: fixture.course.id,
    p_document_id: fixture.document.id,
    p_knowledge_item_id: fixture.knowledge.id,
    p_learning_object_id: fixture.objects[0].id,
    p_prescription_id: fixture.prescription.id,
    p_study_session_id: fixture.session.id,
    p_review_log_id: fixture.reviewLogs[0],
    p_feedback_id: fixture.feedbackId,
  })) {
    const result = await other.client.rpc("record_product_event", eventPayload({ [field]: value, p_idempotency_key: `foreign:${field}` }));
    assert(Boolean(result.error), `foreign ${field} must be rejected by the owner-checking RPC`);
  }

  const privacyKey = await owner.client.rpc("record_product_event", eventPayload({ p_event_name: "document_upload_started", p_course_id: fixture.course.id, p_idempotency_key: "privacy-key", p_properties: { email: "not-allowed" } }));
  const privacyNested = await owner.client.rpc("record_product_event", eventPayload({ p_event_name: "document_processing_failed", p_document_id: fixture.document.id, p_idempotency_key: "privacy-nested", p_properties: { error_category: { message: "not-allowed" } } }));
  assert(Boolean(privacyKey.error) && Boolean(privacyNested.error), "privacy-disallowed event properties must be rejected in the RPC");

  const isolationCourse = await requireData(owner.client.from("courses").select("id").eq("id", fixture.course.id).single(), "course remains after rejected event");
  assert(isolationCourse.id === fixture.course.id, "event failure must not roll back a successful core course action");

  const activation = await requireData(owner.client.rpc("refresh_own_activation_milestones"), "activation status");
  assert(activation.activated === true && activation.activatedWithin24Hours === true && activation.recallAttemptCount === 5, `activation source facts are incomplete: course=${activation.courseConfigured}, uploaded=${activation.documentUploaded}, processed=${activation.documentProcessed}, approved=${activation.approvedGroundedCount}, recalls=${activation.recallAttemptCount}, active=${activation.activated}`);
  const activationAgain = await requireData(owner.client.rpc("refresh_own_activation_milestones"), "idempotent activation status");
  assert(activationAgain.activatedAt === activation.activatedAt, "activation must not create a second activated timestamp");
  const activationEvents = await requireData(owner.client.from("product_events").select("event_name, idempotency_key").in("event_name", ["activation_milestone_reached", "user_activated"]), "activation event read");
  assert(activationEvents.filter((row) => row.event_name === "user_activated").length === 1, "user_activated must be recorded once");
  assert(activationEvents.filter((row) => row.event_name === "activation_milestone_reached").length === 5, "each activation milestone must be recorded once");
  const retention = await requireData(owner.client.rpc("get_own_retention_metrics"), "owner retention metrics");
  const wvrr = await requireData(owner.client.rpc("get_own_weekly_verified_retained_recalls"), "owner WVRR metrics");
  assert(typeof retention.d1Active === "boolean" && typeof retention.d7Active === "boolean" && wvrr.currentWeekCount >= 0, "source-table retention and WVRR metrics must return safe empty-or-count values");
  const otherActivation = await requireData(other.client.rpc("refresh_own_activation_milestones"), "other activation status");
  assert(otherActivation.approvedGroundedCount === 0 && otherActivation.recallAttemptCount === 0, "activation status must not disclose or include another user's data");

  const ownerPurge = await owner.client.rpc("purge_product_events", { p_before: new Date(Date.now() + 86_400_000).toISOString() });
  assert(Boolean(ownerPurge.error), "authenticated users must not execute the retention purge");
}

async function event(client, overrides) {
  const rows = await requireData(client.rpc("record_product_event", eventPayload(overrides)), "owner Product Event record");
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error("Product Event RPC returned an invalid row count");
  return rows[0];
}

function eventPayload(overrides = {}) {
  return {
    p_event_name: "dashboard_viewed",
    p_event_version: 1,
    p_occurred_at: new Date().toISOString(),
    p_source: "route_handler",
    p_route_key: "dashboard",
    p_course_id: null,
    p_document_id: null,
    p_knowledge_item_id: null,
    p_learning_object_id: null,
    p_prescription_id: null,
    p_study_session_id: null,
    p_review_log_id: null,
    p_feedback_id: null,
    p_idempotency_key: `event:${randomUUID()}`,
    p_properties: {},
    p_app_version: null,
    ...overrides,
  };
}

async function createFixture(owner) {
  const course = await requireData(owner.client.from("courses").insert({ user_id: owner.id, title: "P6-06 verification", status: "active" }).select("id").single(), "course creation");
  const profile = await requireData(owner.client.from("course_study_profiles").insert({ course_id: course.id, user_id: owner.id, learning_mode: "medicine", exam_type: "cbt", learner_level: "beginner", exam_date: "2026-12-31", daily_study_minutes: 30, goal: "P6-06 verification", generation_preference: "exam_focused" }).select("profile_version").single(), "profile creation");
  const document = await createDocument(owner, course.id);
  const chunk = await requireData(owner.client.from("document_chunks").insert({ document_id: document.id, page_start: 1, page_end: 1, heading_path: ["verification"], raw_content: "Fact1 Fact2 Fact3 Fact4 Fact5 Fact6 Fact7 Fact8 Fact9 Fact10", normalized_content: "fact1 fact2 fact3 fact4 fact5 fact6 fact7 fact8 fact9 fact10", metadata: {} }).select("id").single(), "chunk creation");
  const knowledge = await requireData(owner.client.from("knowledge_items").insert({ course_id: course.id, title: "P6-06 verification", description: "verification", category: "definition", importance: "essential", estimated_difficulty: 0.2, ai_confidence: 0.9, source_document_id: document.id, source_page_start: 1, source_page_end: 1, source_excerpt: "Fact1", source_chunk_ids: [chunk.id], hierarchy_level: "concept", hierarchy_path: ["verification"], normalized_title: "p6-06-verification", status: "approved" }).select("id").single(), "Knowledge Item creation");
  const objects = await requireData(owner.client.from("learning_objects").insert(Array.from({ length: 10 }, (_, index) => ({ knowledge_item_id: knowledge.id, type: index % 2 === 0 ? "atomic_qa" : "cloze", prompt: index % 2 === 0 ? `Question ${index + 1}` : `Question {{blank}} ${index + 1}`, answer: `Fact${index + 1}`, accepted_answers: [], explanation: "verification", importance: "essential", estimated_difficulty: 0.2, ai_confidence: 0.9, validation_status: "valid", source_document_id: document.id, source_page_start: 1, source_page_end: 1, source_excerpt: "Fact1", source_chunk_ids: [chunk.id], status: "approved", normalized_prompt: `question${index + 1}`, normalized_answer: `fact${index + 1}` }))).select("id"), "Learning Object creation");
  for (const object of objects) {
    const grounding = await requireData(owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }), "grounding verification");
    assert(grounding.groundingStatus === "grounded", "fixture object must be grounded");
  }
  const sessionId = await requireData(owner.client.rpc("create_study_session", { p_course_id: course.id, p_mode: "minutes_5", p_session_type: "new", p_planned_minutes: 5, p_timezone: "Asia/Tokyo", p_learning_object_ids: objects.slice(0, 5).map((object) => object.id) }), "session creation");
  const session = await requireData(owner.client.from("study_sessions").select("id").eq("id", sessionId).single(), "session select");
  const sessionItems = await requireData(owner.client.from("study_session_items").select("id, learning_object_id").eq("study_session_id", session.id).order("position"), "session item select");
  const reviewLogs = [];
  for (const item of sessionItems) {
    const saved = await requireData(owner.client.rpc("record_study_review", { p_session_id: session.id, p_session_item_id: item.id, p_learning_object_id: item.learning_object_id, p_rating: "good", p_user_answer: "response", p_automatic_judgement: true, p_user_corrected_judgement: null, p_response_time_ms: 10_000, p_confidence_level: 4, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: new Date().toISOString(), p_next_card: nextCard(), p_retrievability: 0.9 }), "review save");
    reviewLogs.push(saved.reviewLogId);
  }
  const feedback = await requireData(owner.client.rpc("toggle_learning_object_feedback", { p_learning_object_id: objects[0].id, p_feedback_type: "good_question", p_optional_comment: "", p_source_context: "answer_reveal", p_study_session_id: session.id, p_review_log_id: reviewLogs[0] }), "feedback creation");
  const prescription = await requireData(owner.client.rpc("save_study_prescription", prescriptionInput(course.id, profile.profile_version, knowledge.id, objects[5].id)), "prescription creation");
  return { course, document, knowledge, objects, session, reviewLogs, feedbackId: feedback.feedback.id, prescription: { id: prescription.prescriptionId } };
}

function prescriptionInput(courseId, profileVersion, knowledgeId, objectId) {
  return { p_course_id: courseId, p_prescription_date: new Date().toISOString().slice(0, 10), p_timezone: "Asia/Tokyo", p_profile_version: profileVersion, p_algorithm_version: "p6-06", p_input_fingerprint: `p6-06:${randomUUID()}`, p_plan_status: "on_track", p_exam_date: "2026-12-31", p_days_until_exam: 171, p_daily_study_minutes: 30, p_estimated_minutes: 1, p_estimated_seconds: 55, p_available_seconds: 1800, p_due_count: 0, p_overdue_count: 0, p_new_count: 1, p_deferred_due_count: 0, p_priority_topics: [{ chapter: "verification", itemCount: 1 }], p_seven_day_forecast: forecast(), p_items: [{ learning_object_id: objectId, queue_type: "new_learning", queue_order: 1, estimated_seconds: 55, reason_codes: ["essential", "new_item_needed"], due_at_snapshot: null, overdue_seconds_snapshot: 0, importance_snapshot: "essential", knowledge_item_id: knowledgeId, chapter_snapshot: "verification", is_new: true }] };
}

function forecast() { return Array.from({ length: 7 }, (_, index) => ({ date: `2026-07-${String(index + 1).padStart(2, "0")}`, dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: false })); }
function nextCard() { const reviewedAt = new Date().toISOString(); return { fsrsState: "learning", dueAt: new Date(Date.now() + 86_400_000).toISOString(), stability: 1, difficulty: 5, lastReviewedAt: reviewedAt, scheduledDays: 1, elapsedDays: 0, learningSteps: 0, reps: 1, lapses: 0 }; }

async function createDocument(owner, courseId) {
  const id = randomUUID();
  const path = `${owner.id}/${courseId}/${id}/source.pdf`;
  const upload = await owner.client.storage.from("source-pdfs").upload(path, new Blob(["%PDF-1.4\n"], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (upload.error) throw new Error("Private test PDF upload failed");
  await requireData(owner.client.rpc("register_pdf_document", { p_document_id: id, p_course_id: courseId, p_filename: "verification.pdf", p_storage_path: path, p_mime_type: "application/pdf", p_file_size: 9 }), "document registration");
  await requireData(owner.client.from("documents").update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" }).eq("id", id).select("id").single(), "document processing completion");
  await requireData(owner.client.from("processing_jobs").update({ status: "completed", current_step: "finalizing_document", progress: 100, started_at: new Date().toISOString(), completed_at: new Date().toISOString(), error_message: null }).eq("document_id", id).eq("job_type", "extract_text").select("id").single(), "processing job completion");
  return { id };
}

async function createTestUser(label) {
  const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const response = await client.auth.signUp({ email: `p6-events-${label}-${randomUUID()}@example.test`, password: `P6-${randomUUID()}-aA1!` });
  if (response.error || !response.data.user || !response.data.session) throw new Error("Local test user creation failed");
  return { client, id: response.data.user.id };
}

async function requireData(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
