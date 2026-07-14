import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = localStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string") throw new Error("Local Supabase API URL or anon key is unavailable");

const owner = await testUser("owner");
const other = await testUser("other");
const fixture = await createSampleFixture(owner);
await verifyOnboardingOwnership(owner, other, fixture);
await verifySampleOwnershipAndActivation(owner, other, fixture);
console.log("P6-07 local Supabase verification passed: sample-course idempotency, onboarding RLS/RPC, private Storage, grounded objects, FSRS recalls, Activation, TTFV, and Product Event isolation.");

function localStatus() {
  const output = execFileSync("npx", ["supabase", "status", "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const value = JSON.parse(output);
  if (!value || typeof value !== "object") throw new Error("Local Supabase status is invalid");
  return value;
}

async function createSampleFixture(user) {
  const first = await requireData(user.client.rpc("reserve_own_sample_course"), "sample reservation");
  const second = await requireData(user.client.rpc("reserve_own_sample_course"), "sample reservation retry");
  assert(first.length === 1 && first[0].created === true && second[0].created === false && first[0].course_id === second[0].course_id, "sample reservation must be idempotent");
  const courseId = first[0].course_id;
  const documentId = randomUUID();
  const path = `${user.id}/${courseId}/${documentId}/circulatory-physiology-demo-v1.pdf`;
  const pdf = await readFile(new URL("../public/sample-course/circulatory-physiology-demo-v1.pdf", import.meta.url));
  const upload = await user.client.storage.from("source-pdfs").upload(path, new Blob([pdf], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (upload.error) throw new Error(`sample private PDF upload failed: ${upload.error.message}`);
  await requireData(user.client.rpc("register_pdf_document", { p_document_id: documentId, p_course_id: courseId, p_filename: "circulatory-physiology-demo-v1.pdf", p_storage_path: path, p_mime_type: "application/pdf", p_file_size: pdf.byteLength }), "sample document registration");
  await requireData(user.client.from("documents").update({ page_count: 3, text_page_count: 3, text_character_count: 300, extraction_status: "completed", ocr_status: "not_required" }).eq("id", documentId).select("id").single(), "sample document completion");
  await requireData(user.client.from("processing_jobs").update({ status: "completed", current_step: "finalizing_document", progress: 100, started_at: new Date().toISOString(), completed_at: new Date().toISOString() }).eq("document_id", documentId).eq("job_type", "extract_text").select("id").single(), "sample job completion");
  const chunks = await requireData(user.client.from("document_chunks").insert([1, 2, 3].map((page) => ({ document_id: documentId, page_start: page, page_end: page, heading_path: ["循環生理の基礎"], raw_content: `概念${page}はサンプル教材の根拠です。答え${page}を確認する。`, normalized_content: `概念${page}はサンプル教材の根拠です答え${page}を確認する`, metadata: { prepared_demo: true, template_version: 1 } }))).select("id, page_start"), "sample chunks");
  const chunkByPage = new Map(chunks.map((chunk) => [chunk.page_start, chunk.id]));
  const knowledgeRows = Array.from({ length: 13 }, (_, index) => {
    const page = (index % 3) + 1; const chunkId = chunkByPage.get(page);
    if (!chunkId) throw new Error("sample chunk missing");
    return { course_id: courseId, title: `デモ概念${index + 1}`, description: "準備済みデモの根拠付き概念", category: "definition", importance: "standard", estimated_difficulty: 0.3, ai_confidence: 1, source_document_id: documentId, source_page_start: page, source_page_end: page, source_excerpt: `概念${page}はサンプル教材の根拠です。答え${page}を確認する。`, source_chunk_ids: [chunkId], hierarchy_level: "concept", hierarchy_path: ["循環生理の基礎"], normalized_title: `デモ概念${index + 1}`, status: "approved", provider_item_key: `verification-v1-${index + 1}` };
  });
  const knowledge = await requireData(user.client.from("knowledge_items").insert(knowledgeRows).select("id, source_document_id, source_page_start, source_page_end, source_excerpt, source_chunk_ids"), "sample knowledge items");
  await requireData(user.client.from("knowledge_item_sources").insert(knowledge.map((item) => ({ knowledge_item_id: item.id, document_chunk_id: item.source_chunk_ids[0] }))).select("knowledge_item_id"), "sample source links");
  const objects = await requireData(user.client.from("learning_objects").insert(knowledge.map((item, index) => ({ knowledge_item_id: item.id, type: index % 2 === 0 ? "atomic_qa" : "cloze", prompt: index % 2 === 0 ? `デモ問題${index + 1}の答えは何ですか。` : `デモ問題${index + 1}：{{blank}}`, answer: `答え${(index % 3) + 1}`, accepted_answers: [`答え${(index % 3) + 1}`], explanation: "準備済みデモの根拠に基づく説明", importance: "standard", estimated_difficulty: 0.3, ai_confidence: 1, validation_status: "valid", source_document_id: item.source_document_id, source_page_start: item.source_page_start, source_page_end: item.source_page_end, source_excerpt: item.source_excerpt, source_chunk_ids: item.source_chunk_ids, status: "approved", normalized_prompt: `デモ問題${index + 1}`, normalized_answer: `答え${(index % 3) + 1}`, provider_item_key: `verification-v1-${index + 1}` }))).select("id"), "sample Learning Objects");
  for (const object of objects) {
    const grounded = await requireData(user.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }), "sample grounding");
    assert(grounded.groundingStatus === "grounded", "each sample Learning Object must be grounded");
  }
  return { courseId, documentId, path, objectIds: objects.map((object) => object.id) };
}

async function verifyOnboardingOwnership(owner, other, fixture) {
  const direct = await owner.client.from("user_onboarding_states").insert({ user_id: owner.id, onboarding_version: 1, last_step: "welcome" });
  assert(Boolean(direct.error), "direct onboarding-state insert must be denied");
  const saved = await requireData(owner.client.rpc("save_own_onboarding_state", { p_onboarding_version: 1, p_selected_path: "sample_course", p_last_step: "first_study_ready", p_sample_course_id: fixture.courseId, p_action: "start" }), "owner onboarding state");
  assert(saved.user_id === owner.id && saved.sample_course_id === fixture.courseId, "owner state must retain only the owner sample course");
  await requireData(owner.client.rpc("save_own_onboarding_state", { p_onboarding_version: 1, p_selected_path: "sample_course", p_last_step: "first_study_ready", p_sample_course_id: fixture.courseId, p_action: "dismiss" }), "dismiss onboarding");
  const resumed = await requireData(owner.client.rpc("save_own_onboarding_state", { p_onboarding_version: 1, p_selected_path: "sample_course", p_last_step: "first_study_ready", p_sample_course_id: fixture.courseId, p_action: "resume" }), "resume onboarding");
  assert(resumed.dismissed_at === null && resumed.resumed_at !== null, "dismiss and completion/resume must remain distinct");
  const crossRead = await other.client.from("user_onboarding_states").select("user_id").eq("user_id", owner.id);
  assert(!crossRead.error && crossRead.data.length === 0, "other user must not read owner onboarding state");
  const foreignSample = await other.client.rpc("save_own_onboarding_state", { p_onboarding_version: 1, p_selected_path: "sample_course", p_last_step: "course_ready", p_sample_course_id: fixture.courseId, p_action: "start" });
  assert(Boolean(foreignSample.error), "other user must not attach the owner sample course");
}

async function verifySampleOwnershipAndActivation(owner, other, fixture) {
  for (const [table, id] of [["courses", fixture.courseId], ["documents", fixture.documentId], ["learning_objects", fixture.objectIds[0]]]) {
    const cross = await other.client.from(table).select("id").eq("id", id);
    assert(!cross.error && cross.data.length === 0, `other user must not read owner ${table}`);
  }
  const download = await other.client.storage.from("source-pdfs").download(fixture.path);
  assert(Boolean(download.error), "other user must not download owner sample PDF");
  const foreignEvent = await other.client.rpc("record_product_event", eventPayload({ p_event_name: "sample_course_created", p_course_id: fixture.courseId, p_idempotency_key: `foreign:${randomUUID()}`, p_properties: { sample_version: 1 } }));
  assert(Boolean(foreignEvent.error), "other user must not record an event for owner sample course");
  const invalidEvent = await owner.client.rpc("record_product_event", eventPayload({ p_event_name: "sample_course_created", p_course_id: fixture.courseId, p_idempotency_key: `invalid:${randomUUID()}`, p_properties: { sample_version: 1, pdf_name: "forbidden" } }));
  assert(Boolean(invalidEvent.error), "event validation failure must not alter sample data");
  const retained = await requireData(owner.client.from("learning_objects").select("id").eq("source_document_id", fixture.documentId), "sample retained after event failure");
  assert(retained.length === 13, "event failure must not roll back sample creation");
  await requireData(owner.client.rpc("record_product_event", eventPayload({ p_event_name: "sample_course_created", p_course_id: fixture.courseId, p_document_id: fixture.documentId, p_idempotency_key: `sample:${fixture.courseId}`, p_properties: { sample_version: 1 } })), "sample event");
  const sessionId = await requireData(owner.client.rpc("create_study_session", { p_course_id: fixture.courseId, p_mode: "minutes_5", p_session_type: "new", p_planned_minutes: 5, p_timezone: "Asia/Tokyo", p_learning_object_ids: fixture.objectIds.slice(0, 5) }), "sample study session");
  const sessionItems = await requireData(owner.client.from("study_session_items").select("id, learning_object_id").eq("study_session_id", sessionId).order("position"), "sample session items");
  for (const item of sessionItems) await requireData(owner.client.rpc("record_study_review", { p_session_id: sessionId, p_session_item_id: item.id, p_learning_object_id: item.learning_object_id, p_rating: "good", p_user_answer: "答え", p_automatic_judgement: true, p_user_corrected_judgement: null, p_response_time_ms: 5_000, p_confidence_level: 4, p_hint_used: false, p_idempotency_key: randomUUID(), p_reviewed_at: new Date().toISOString(), p_next_card: nextCard(), p_retrievability: 0.9 }), "sample FSRS review");
  const activation = await requireData(owner.client.rpc("refresh_own_activation_milestones"), "sample activation");
  assert(activation.activated === true && activation.approvedGroundedCount >= 10 && activation.recallAttemptCount === 5 && activation.timeToFirstValueSeconds !== null, "sample must reach Activation and TTFV after five valid recalls");
  const reconciled = await requireData(owner.client.rpc("reconcile_own_onboarding_completion"), "onboarding completion reconciliation");
  assert(reconciled.completed_at !== null && reconciled.last_step === "activated", "only Activation reconciliation may complete onboarding");
}

function eventPayload(overrides = {}) { return { p_event_name: "dashboard_viewed", p_event_version: 1, p_occurred_at: new Date().toISOString(), p_source: "route_handler", p_route_key: "onboarding", p_course_id: null, p_document_id: null, p_knowledge_item_id: null, p_learning_object_id: null, p_prescription_id: null, p_study_session_id: null, p_review_log_id: null, p_feedback_id: null, p_idempotency_key: `event:${randomUUID()}`, p_properties: {}, p_app_version: null, ...overrides }; }
function nextCard() { const reviewedAt = new Date().toISOString(); return { fsrsState: "learning", dueAt: new Date(Date.now() + 86_400_000).toISOString(), stability: 1, difficulty: 5, lastReviewedAt: reviewedAt, scheduledDays: 1, elapsedDays: 0, learningSteps: 0, reps: 1, lapses: 0 }; }
async function testUser(label) { const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }); const result = await client.auth.signUp({ email: `p6-07-${label}-${randomUUID()}@example.test`, password: `P6-${randomUUID()}-aA1!` }); if (result.error || !result.data.user || !result.data.session) throw new Error("Local test user creation failed"); return { client, id: result.data.user.id }; }
async function requireData(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
