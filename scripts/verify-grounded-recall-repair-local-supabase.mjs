import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = JSON.parse(execFileSync(process.execPath, [new URL("../node_modules/supabase/dist/supabase.js", import.meta.url).pathname, "status", "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const owner = await user("owner");
const other = await user("other");
const fixture = await createFixture(owner);

const knowledge = await reviewAndSelect(owner, fixture.origins.knowledge, "again", "knowledge_gap");
assert(knowledge.selection.outcome === "started" && knowledge.selection.learningObjectId === fixture.repairs.cloze, "Again + knowledge_gap must select a grounded Cloze repair");
await completeRepair(owner, knowledge, "again");
const afterKnowledge = await own(owner.client.from("study_sessions").select("completed_items, cards_reviewed, hard_count, again_count").eq("id", knowledge.sessionId).single(), "session after repair");
assert(afterKnowledge.completed_items === 1 && afterKnowledge.cards_reviewed === 1 && afterKnowledge.again_count === 1, "repair must not increase normal session or Prescription-equivalent completion counters");

const confusion = await reviewAndSelect(owner, fixture.origins.confusion, "hard", "confusion");
assert(confusion.selection.learningObjectId === fixture.repairs.compare, "Hard + confusion must select Compare/Contrast");
const causal = await reviewAndSelect(owner, fixture.origins.causal, "again", "causal_gap");
assert(causal.selection.learningObjectId === fixture.repairs.cause, "causal_gap must select Cause/Effect");
const taxonomy = await reviewAndSelect(owner, fixture.origins.taxonomyOrigin, "again", "knowledge_gap");
assert(taxonomy.selection.learningObjectId === fixture.repairs.taxonomyCloze && taxonomy.selection.repairScope === "taxonomy", "related taxonomy must provide a grounded fallback when the Knowledge Item has no matching repair");
const unavailable = await reviewAndSelect(owner, fixture.origins.unavailable, "again", "knowledge_gap");
assert(unavailable.selection.outcome === "unavailable", "no suitable existing object must not generate a new repair");
const issue = await reviewAndSelect(owner, fixture.origins.issue, "hard", "question_issue");
assert(issue.selection.outcome === "question_issue", "question_issue must route without a repair question");
const skipped = await reviewAndSelect(owner, fixture.origins.skip, "again", "skip");
assert(skipped.selection.outcome === "skipped" && skipped.selection.learningObjectId === null, "skip must continue without a repair question");
await own(owner.client.rpc("record_product_event", eventPayload({ p_course_id: fixture.courseId, p_learning_object_id: fixture.repairs.cloze, p_study_session_id: knowledge.sessionId, p_review_log_id: knowledge.repairReviewLogId, p_properties: { reason_code: "knowledge_gap", question_type: "cloze", repair_scope: "same_knowledge_item" } })), "privacy-safe repair event");
const unsafeEvent = await owner.client.rpc("record_product_event", eventPayload({ p_course_id: fixture.courseId, p_properties: { source_excerpt: "must-not-be-recorded" } }));
assert(Boolean(unsafeEvent.error), "repair events must reject source excerpts");
const foreignEvent = await other.client.rpc("record_product_event", eventPayload({ p_course_id: fixture.courseId, p_learning_object_id: fixture.repairs.cloze, p_properties: { reason_code: "knowledge_gap", question_type: "cloze", repair_scope: "same_knowledge_item" } }));
assert(Boolean(foreignEvent.error), "other user must not record an event for owner repair data");
await verifyPrescriptionIsolation(owner, other, fixture);

const repairRows = await own(owner.client.from("recall_repairs").select("reason, status, repair_learning_object_id, repair_review_log_id").eq("user_id", owner.id), "owner repair rows");
assert(repairRows.some((row) => row.reason === "knowledge_gap" && row.status === "completed" && row.repair_review_log_id), "repair completion must retain a separate review log");
assert(repairRows.some((row) => row.reason === "causal_gap" && row.repair_learning_object_id === fixture.repairs.cause), "cause repair provenance must be retained");
const foreignRead = await other.client.from("recall_repairs").select("id").eq("id", knowledge.selection.repairId);
assert(!foreignRead.error && foreignRead.data.length === 0, "other user must not read owner repair records");
const foreignStart = await other.client.rpc("start_own_recall_repair", { p_review_log_id: knowledge.reviewLogId, p_reason: "knowledge_gap" });
assert(Boolean(foreignStart.error), "other user must not start repair from owner review log");
const chained = await owner.client.rpc("start_own_recall_repair", { p_review_log_id: knowledge.repairReviewLogId, p_reason: "knowledge_gap" });
assert(Boolean(chained.error), "a repair review must never start a repair chain");

console.log("Adaptive Grounded Recall Repair local verification passed: Again/Hard routing, grounded-only fallback, exam-adaptive Daily Prescription follow-up, FSRS separation, no chain, and two-user RLS/RPC isolation.");

async function createFixture(actor) {
  const course = await own(actor.client.from("courses").insert({ user_id: actor.id, title: `Recall Repair ${randomUUID()}`, learning_mode: "medicine", status: "active" }).select("id").single(), "course");
  const profile = await own(actor.client.from("course_study_profiles").insert({ course_id: course.id, user_id: actor.id, learning_mode: "medicine", exam_type: "cbt", learner_level: "intermediate", daily_study_minutes: 10, goal: "", generation_preference: "balanced" }).select("profile_version").single(), "study profile");
  const documentId = randomUUID();
  const path = `${actor.id}/${course.id}/${documentId}/repair.pdf`;
  const bytes = new TextEncoder().encode("%PDF-1.4\n% local recall repair\n");
  const upload = await actor.client.storage.from("source-pdfs").upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (upload.error) throw new Error(`upload failed: ${upload.error.message}`);
  await own(actor.client.rpc("register_pdf_document", { p_document_id: documentId, p_course_id: course.id, p_filename: "repair.pdf", p_storage_path: path, p_mime_type: "application/pdf", p_file_size: bytes.byteLength }), "document");
  await own(actor.client.from("documents").update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" }).eq("id", documentId).select("id").single(), "document completion");
  const text = "gap-origin、confusion-origin、causal-origin、unavailable-origin、issue-origin、skip-origin、prescription-origin、taxonomy-originの答えはAlphaである。Alpha is a fact. AとBの症状の違いは何ですか。Aは変動性、Bは持続性である。AとBの機序の共通点は基本概念である。原因因子は結果反応を引き起こす。根拠付きの補強問題である。";
  const chunk = await own(actor.client.from("document_chunks").insert({ document_id: documentId, page_start: 1, page_end: 1, heading_path: ["Repair"], raw_content: text, normalized_content: text, metadata: {} }).select("id").single(), "chunk");
  const gap = await createKnowledge(actor, course.id, documentId, chunk.id, text, "gap");
  const confusion = await createKnowledge(actor, course.id, documentId, chunk.id, text, "confusion");
  const causal = await createKnowledge(actor, course.id, documentId, chunk.id, text, "causal");
  const unavailable = await createKnowledge(actor, course.id, documentId, chunk.id, text, "unavailable");
  const issue = await createKnowledge(actor, course.id, documentId, chunk.id, text, "issue");
  const skip = await createKnowledge(actor, course.id, documentId, chunk.id, text, "skip");
  const prescription = await createKnowledge(actor, course.id, documentId, chunk.id, text, "prescription");
  const taxonomyOrigin = await createKnowledge(actor, course.id, documentId, chunk.id, text, "taxonomy-origin");
  const taxonomyCandidate = await createKnowledge(actor, course.id, documentId, chunk.id, text, "taxonomy-candidate");
  const origins = {
    knowledge: await object(actor, gap.id, documentId, chunk.id, text, "atomic_qa", "gap-origin"),
    confusion: await object(actor, confusion.id, documentId, chunk.id, text, "atomic_qa", "confusion-origin"),
    causal: await object(actor, causal.id, documentId, chunk.id, text, "atomic_qa", "causal-origin"),
    unavailable: await object(actor, unavailable.id, documentId, chunk.id, text, "atomic_qa", "unavailable-origin"),
    issue: await object(actor, issue.id, documentId, chunk.id, text, "atomic_qa", "issue-origin"),
    skip: await object(actor, skip.id, documentId, chunk.id, text, "atomic_qa", "skip-origin"),
    prescription: await object(actor, prescription.id, documentId, chunk.id, text, "atomic_qa", "prescription-origin"),
    taxonomyOrigin: await object(actor, taxonomyOrigin.id, documentId, chunk.id, text, "atomic_qa", "taxonomy-origin"),
  };
  const repairs = {
    cloze: await object(actor, gap.id, documentId, chunk.id, text, "cloze", "gap-cloze"),
    compare: await object(actor, confusion.id, documentId, chunk.id, text, "compare_contrast", "confusion-compare"),
    cause: await object(actor, causal.id, documentId, chunk.id, text, "cause_effect", "causal-cause"),
    prescriptionCloze: await object(actor, prescription.id, documentId, chunk.id, text, "cloze", "prescription-cloze"),
    taxonomyCloze: await object(actor, taxonomyCandidate.id, documentId, chunk.id, text, "cloze", "taxonomy-cloze"),
  };
  for (const id of Object.values({ ...origins, ...repairs })) {
    const grounded = await own(actor.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: id }), "grounding");
    assert(grounded.groundingStatus === "grounded", "fixture must be grounded");
  }
  const taxonomyTerm = await own(actor.client.from("medical_taxonomy_terms").select("id").eq("dimension", "knowledge_kind").eq("code", "definition").single(), "taxonomy term");
  await own(actor.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: taxonomyOrigin.id, p_taxonomy_term_id: taxonomyTerm.id, p_assignment_role: "primary", p_replace_primary: true }), "origin taxonomy assignment");
  await own(actor.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: taxonomyCandidate.id, p_taxonomy_term_id: taxonomyTerm.id, p_assignment_role: "primary", p_replace_primary: true }), "candidate taxonomy assignment");
  return { courseId: course.id, profileVersion: profile.profile_version, prescriptionKnowledgeId: prescription.id, origins, repairs };
}

async function createKnowledge(actor, courseId, documentId, chunkId, excerpt, key) {
  return own(actor.client.from("knowledge_items").insert({ course_id: courseId, title: `Repair ${key}`, description: excerpt, category: "definition", importance: "important", estimated_difficulty: 0.4, ai_confidence: 1, source_document_id: documentId, source_page_start: 1, source_page_end: 1, source_excerpt: excerpt, source_chunk_ids: [chunkId], hierarchy_level: "concept", hierarchy_path: ["Repair"], normalized_title: `repair-${key}`, status: "approved", provider_item_key: `repair-${key}` }).select("id").single(), `knowledge ${key}`);
}

async function object(actor, knowledgeId, documentId, chunkId, excerpt, type, key) {
  const base = { knowledge_item_id: knowledgeId, prompt: `${key}の答えを答えてください。`, answer: type === "cloze" ? "Alpha" : type === "cause_effect" ? "Y" : "Alpha", accepted_answers: [], explanation: "根拠付きの補強問題です。", importance: "important", estimated_difficulty: 0.4, ai_confidence: 1, validation_status: "valid", validation_issues: [], source_document_id: documentId, source_page_start: 1, source_page_end: 1, source_excerpt: excerpt, source_chunk_ids: [chunkId], status: "approved", user_edited: false, user_confirmed: true, provider_item_key: key, normalized_prompt: `${key}-prompt`, normalized_answer: type === "cause_effect" ? "Y" : "Alpha", is_regeneration_candidate: false };
  const shape = type === "cause_effect" ? { ...base, type, schema_version: "cause-effect-v1", cause_effect_direction: "cause_to_effect", cause: "原因因子", effect: "結果反応", prompt: "原因因子は何を引き起こしますか。", answer: "結果反応", normalized_prompt: "cause-factor-result", normalized_answer: "result-response" } : type === "compare_contrast" ? { ...base, type, schema_version: "compare-contrast-v1", comparison_mode: "similarities_and_differences", subject_a: "A", subject_b: "B", comparison_axes: ["mechanism", "symptoms"], expected_similarities: [{ axis: "mechanism", sharedFeature: "基本概念" }], expected_differences: [{ axis: "symptoms", subjectAFeature: "変動性", subjectBFeature: "持続性" }], prompt: "AとBの症状の違いは何ですか。", answer: "Aは変動性、Bは持続性", normalized_prompt: "a-b-symptoms", normalized_answer: "a変動b持続" } : { ...base, type, prompt: type === "cloze" ? "{{blank}} is a fact." : base.prompt };
  return (await own(actor.client.from("learning_objects").insert(shape).select("id").single(), `object ${key}`)).id;
}

async function reviewAndSelect(actor, objectId, rating, reason) {
  const sessionId = await own(actor.client.rpc("create_study_session", { p_course_id: null, p_mode: "minutes_5", p_session_type: "new", p_planned_minutes: 5, p_timezone: "Asia/Tokyo", p_learning_object_ids: [objectId] }), "session");
  return reviewExistingSession(actor, sessionId, objectId, rating, reason);
}

async function reviewExistingSession(actor, sessionId, objectId, rating, reason) {
  const item = await own(actor.client.from("study_session_items").select("id").eq("study_session_id", sessionId).single(), "session item");
  const reviewedAt = new Date().toISOString();
  const review = await own(actor.client.rpc("record_study_review", { p_session_id: sessionId, p_session_item_id: item.id, p_learning_object_id: objectId, p_rating: rating, p_user_answer: "", p_automatic_judgement: false, p_user_corrected_judgement: null, p_response_time_ms: 1000, p_confidence_level: null, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: reviewedAt, p_next_card: card(), p_retrievability: 0.5 }), "original review");
  const selection = await own(actor.client.rpc("start_own_recall_repair", { p_review_log_id: review.reviewLogId, p_reason: reason }), "repair selection");
  return { sessionId, reviewLogId: review.reviewLogId, selection, repairReviewLogId: null };
}

async function completeRepair(actor, flow, rating) {
  const repair = await own(actor.client.from("study_session_items").select("id, learning_object_id").eq("recall_repair_id", flow.selection.repairId).single(), "repair session item");
  const payload = { p_session_id: flow.sessionId, p_session_item_id: repair.id, p_learning_object_id: repair.learning_object_id, p_rating: rating, p_user_answer: "", p_automatic_judgement: false, p_user_corrected_judgement: null, p_response_time_ms: 1000, p_confidence_level: null, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: new Date().toISOString(), p_next_card: card(), p_retrievability: 0.5 };
  const result = await own(actor.client.rpc("record_study_review", payload), "repair review");
  const retry = await own(actor.client.rpc("record_study_review", payload), "idempotent repair retry");
  assert(retry.reviewLogId === result.reviewLogId && retry.isRecallRepair === true, "an idempotent repair retry must not create a second review");
  flow.repairReviewLogId = result.reviewLogId;
  return repair.id;
}

async function verifyPrescriptionIsolation(actor, otherActor, fixture) {
  const prescription = await own(actor.client.rpc("save_study_prescription", prescriptionInput(fixture)), "prescription");
  const started = await own(actor.client.rpc("start_study_prescription", { p_prescription_id: prescription.prescriptionId }), "prescription start");
  const flow = await reviewExistingSession(actor, started.sessionId, fixture.origins.prescription, "again", "knowledge_gap");
  assert(flow.selection.learningObjectId === fixture.repairs.prescriptionCloze, "prescription repair must select the existing Cloze object");
  const beforeRepair = await own(actor.client.from("study_prescription_items").select("id, completed_at, study_session_item_id").eq("prescription_id", prescription.prescriptionId).single(), "completed prescription item");
  assert(beforeRepair.completed_at !== null, "the originating review must complete only its Prescription item");
  const repairItemId = await completeRepair(actor, flow, "hard");
  const afterRepair = await own(actor.client.from("study_prescription_items").select("id, completed_at, study_session_item_id").eq("prescription_id", prescription.prescriptionId).single(), "prescription after repair");
  const session = await own(actor.client.from("study_sessions").select("completed_items, cards_reviewed, again_count, hard_count").eq("id", started.sessionId).single(), "prescription session after repair");
  assert(afterRepair.id === beforeRepair.id && afterRepair.completed_at === beforeRepair.completed_at && afterRepair.study_session_item_id !== repairItemId, "a repair must not add or re-complete a Daily Prescription item");
  assert(session.completed_items === 1 && session.cards_reviewed === 1 && session.again_count === 1 && session.hard_count === 0, "a repair rating must not inflate normal session completion counters");

  const repairObject = await own(actor.client.from("learning_objects").select("knowledge_item_id").eq("id", fixture.repairs.prescriptionCloze).single(), "repair Learning Object");
  const adaptivePrescription = await own(actor.client.rpc("save_study_prescription", adaptivePrescriptionInput(fixture, fixture.repairs.prescriptionCloze, repairObject.knowledge_item_id)), "adaptive prescription");
  const date = new Date().toISOString().slice(0, 10);
  const followUp = [{ repair_id: flow.selection.repairId, learning_object_id: fixture.repairs.prescriptionCloze, target_date: date, not_before_at: null, policy: "exam_3_7_next_day" }];
  const attached = await own(actor.client.rpc("attach_own_adaptive_recall_repair_follow_ups", { p_prescription_id: adaptivePrescription.prescriptionId, p_follow_ups: followUp }), "adaptive repair attachment");
  assert(attached.attachedCount === 1, "one completed repair must attach at most one adaptive follow-up");
  const attachedAgain = await own(actor.client.rpc("attach_own_adaptive_recall_repair_follow_ups", { p_prescription_id: adaptivePrescription.prescriptionId, p_follow_ups: followUp }), "idempotent adaptive repair attachment");
  assert(attachedAgain.attachedCount === 1, "reattaching the same follow-up must be idempotent");
  const adaptiveItem = await own(actor.client.from("study_prescription_items").select("id, recall_repair_id, recall_repair_policy, completed_at").eq("prescription_id", adaptivePrescription.prescriptionId).single(), "adaptive prescription item");
  assert(adaptiveItem.recall_repair_id === flow.selection.repairId && adaptiveItem.recall_repair_policy === "exam_3_7_next_day", "adaptive follow-up must retain repair provenance without copied content");
  const foreignAttach = await otherActor.client.rpc("attach_own_adaptive_recall_repair_follow_ups", { p_prescription_id: adaptivePrescription.prescriptionId, p_follow_ups: followUp });
  assert(Boolean(foreignAttach.error), "other user must not attach a foreign adaptive repair follow-up");
  const foreignItemRead = await otherActor.client.from("study_prescription_items").select("id").eq("id", adaptiveItem.id);
  assert(!foreignItemRead.error && foreignItemRead.data.length === 0, "other user must not read adaptive repair prescription items");

  const adaptiveSession = await own(actor.client.rpc("start_study_prescription", { p_prescription_id: adaptivePrescription.prescriptionId }), "adaptive prescription start");
  const adaptiveSessionItem = await own(actor.client.from("study_session_items").select("id").eq("study_session_id", adaptiveSession.sessionId).single(), "adaptive session item");
  const beforeLogs = await own(actor.client.from("review_logs").select("id").eq("learning_object_id", fixture.repairs.prescriptionCloze), "adaptive review logs before");
  await own(actor.client.rpc("record_study_review", { p_session_id: adaptiveSession.sessionId, p_session_item_id: adaptiveSessionItem.id, p_learning_object_id: fixture.repairs.prescriptionCloze, p_rating: "good", p_user_answer: "", p_automatic_judgement: true, p_user_corrected_judgement: null, p_response_time_ms: 1000, p_confidence_level: null, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: new Date().toISOString(), p_next_card: card(), p_retrievability: 0.9 }), "adaptive follow-up review");
  const afterLogs = await own(actor.client.from("review_logs").select("id").eq("learning_object_id", fixture.repairs.prescriptionCloze), "adaptive review logs after");
  const completedAdaptiveItem = await own(actor.client.from("study_prescription_items").select("completed_at").eq("id", adaptiveItem.id).single(), "completed adaptive prescription item");
  assert(afterLogs.length === beforeLogs.length + 1 && completedAdaptiveItem.completed_at !== null, "the scheduled follow-up must save one ordinary review and complete its own Prescription item");
}

function card() { const now = new Date().toISOString(); return { fsrsState: "learning", dueAt: new Date(Date.now() + 86_400_000).toISOString(), stability: 1, difficulty: 5, lastReviewedAt: now, scheduledDays: 1, elapsedDays: 0, learningSteps: 0, reps: 1, lapses: 0 }; }
function prescriptionInput(fixture) { const date = new Date().toISOString().slice(0, 10); return { p_course_id: fixture.courseId, p_prescription_date: date, p_timezone: "Asia/Tokyo", p_profile_version: fixture.profileVersion, p_algorithm_version: "grounded-recall-repair-local", p_input_fingerprint: `repair-${randomUUID()}`, p_plan_status: "on_track", p_exam_date: null, p_days_until_exam: null, p_daily_study_minutes: 10, p_estimated_minutes: 2, p_estimated_seconds: 75, p_available_seconds: 600, p_due_count: 0, p_overdue_count: 0, p_new_count: 1, p_deferred_due_count: 0, p_priority_topics: [{ chapter: "Repair", itemCount: 1 }], p_seven_day_forecast: Array.from({ length: 7 }, (_, index) => ({ date: new Date(Date.now() + index * 86_400_000).toISOString().slice(0, 10), dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: false })), p_items: [{ learning_object_id: fixture.origins.prescription, queue_type: "new_learning", queue_order: 1, estimated_seconds: 75, reason_codes: ["important", "new_item_needed"], due_at_snapshot: null, overdue_seconds_snapshot: 0, importance_snapshot: "important", knowledge_item_id: fixture.prescriptionKnowledgeId, chapter_snapshot: "Repair", is_new: true }] }; }
function adaptivePrescriptionInput(fixture, learningObjectId, knowledgeItemId) { const date = new Date().toISOString().slice(0, 10); return { p_course_id: fixture.courseId, p_prescription_date: date, p_timezone: "Asia/Tokyo", p_profile_version: fixture.profileVersion, p_algorithm_version: "adaptive-grounded-recall-repair-local", p_input_fingerprint: `adaptive-repair-${randomUUID()}`, p_plan_status: "on_track", p_exam_date: date, p_days_until_exam: 5, p_daily_study_minutes: 10, p_estimated_minutes: 2, p_estimated_seconds: 75, p_available_seconds: 600, p_due_count: 0, p_overdue_count: 0, p_new_count: 0, p_deferred_due_count: 0, p_priority_topics: [{ chapter: "Repair", itemCount: 1 }], p_seven_day_forecast: Array.from({ length: 7 }, (_, index) => ({ date: new Date(Date.now() + index * 86_400_000).toISOString().slice(0, 10), dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: false })), p_items: [{ learning_object_id: learningObjectId, queue_type: "recall_repair_follow_up", queue_order: 1, estimated_seconds: 75, reason_codes: ["recall_repair_follow_up"], due_at_snapshot: null, overdue_seconds_snapshot: 0, importance_snapshot: "important", knowledge_item_id: knowledgeItemId, chapter_snapshot: "Repair", is_new: false }] }; }
function eventPayload(overrides = {}) { return { p_event_name: "recall_repair_started", p_event_version: 1, p_occurred_at: new Date().toISOString(), p_source: "route_handler", p_route_key: "study_session", p_course_id: null, p_document_id: null, p_knowledge_item_id: null, p_learning_object_id: null, p_prescription_id: null, p_study_session_id: null, p_review_log_id: null, p_feedback_id: null, p_idempotency_key: `repair:${randomUUID()}`, p_properties: {}, p_app_version: null, ...overrides }; }
async function user(label) { const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }); const signed = await client.auth.signUp({ email: `repair-${label}-${randomUUID()}@example.test`, password: `Rr-${randomUUID()}-aA1!` }); if (signed.error || !signed.data.user || !signed.data.session) throw new Error(`test user creation failed: ${signed.error?.message ?? "no authenticated session"}`); return { client, id: signed.data.user.id }; }
async function own(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
