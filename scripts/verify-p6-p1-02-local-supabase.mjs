import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = localStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string") throw new Error("Local Supabase API or anon credentials are unavailable");
const userA = await testUser("a");
const userB = await testUser("b");
const fixtureA = await createFixture(userA, "a");
const fixtureB = await createFixture(userB, "b");
await verifyOwnerRoute(userA, fixtureA);
await verifyOwnerRoute(userB, fixtureB);
await verifyCrossUser(userA, fixtureA, userB, fixtureB);
await verifyCrossUser(userB, fixtureB, userA, fixtureA);
await verifyEvents(userA, userB, fixtureA);
console.log("P6-P1-02 local Supabase verification passed: Fresh schema, owner snapshots, bidirectional RLS, taxonomy RPC, Learning Object ownership, Storage signed URL isolation, Grounding authorization, and Product Event failure isolation.");

function localStatus() {
  const cli = new URL("../node_modules/supabase/dist/supabase.js", import.meta.url);
  const output = execFileSync(process.execPath, [cli.pathname, "status", "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const value = JSON.parse(output);
  if (!value || typeof value !== "object") throw new Error("Local Supabase status is invalid");
  return value;
}

async function createFixture(user, label) {
  const course = await requireData(user.client.from("courses").insert({ user_id: user.id, title: `Router ${label}`, learning_mode: "medicine", status: "active" }).select("id").single(), "course");
  await requireData(user.client.from("course_study_profiles").insert({
    course_id: course.id, user_id: user.id, learning_mode: "medicine", exam_type: "cbt",
    learner_level: "intermediate", daily_study_minutes: 10, goal: "", generation_preference: "balanced",
  }).select("id").single(), "study profile");
  const source = await createSource(user, course.id, label);
  const knowledge = await requireData(user.client.from("knowledge_items").insert({
    course_id: course.id, title: `定義 ${label}`, description: "短い定義を想起する項目です。", category: "definition", importance: "essential",
    estimated_difficulty: 0.3, ai_confidence: 1, source_document_id: source.documentId, source_page_start: 1, source_page_end: 1,
    source_excerpt: "血圧は血管壁にかかる圧力である。", source_chunk_ids: [source.chunkId], hierarchy_level: "concept",
    hierarchy_path: ["Router verification"], normalized_title: `router-${label}`, status: "approved", provider_item_key: `router-${label}`,
  }).select("id").single(), "Knowledge Item");
  const term = await requireData(user.client.from("medical_taxonomy_terms").select("id").eq("dimension", "knowledge_kind").eq("code", "definition").single(), "definition term");
  await requireData(user.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: knowledge.id, p_taxonomy_term_id: term.id, p_assignment_role: "primary", p_replace_primary: true }), "taxonomy assignment");
  const object = await requireData(user.client.from("learning_objects").insert({
    knowledge_item_id: knowledge.id, type: "cloze", prompt: "{{blank}}は血管壁にかかる圧力である。", answer: "血圧", accepted_answers: ["血圧"],
    explanation: "根拠文章に含まれる定義です。", hint: null, misconception: null, importance: "essential", estimated_difficulty: 0.3,
    ai_confidence: 1, validation_status: "valid", source_document_id: source.documentId, source_page_start: 1, source_page_end: 1,
    source_excerpt: "血圧は血管壁にかかる圧力である。", source_chunk_ids: [source.chunkId], user_edited: false, status: "draft",
    provider_item_key: `router-${label}`, normalized_prompt: `routerprompt${label}`, normalized_answer: "血圧", validation_issues: [], user_confirmed: false,
    is_regeneration_candidate: false,
  }).select("id").single(), "Learning Object");
  await requireData(user.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }), "Grounding");
  const decision = await requireData(user.client.from("question_route_decisions").insert(decisionRow(user, course.id, knowledge.id, object.id)).select("id, decision_status").single(), "route decision");
  return { courseId: course.id, knowledgeId: knowledge.id, objectId: object.id, decisionId: decision.id, storagePath: source.storagePath };
}

async function createSource(user, courseId, label) {
  const documentId = randomUUID();
  const storagePath = `${user.id}/${courseId}/${documentId}/router-${label}.pdf`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% router ${label}\n`);
  const upload = await user.client.storage.from("source-pdfs").upload(storagePath, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (upload.error) throw new Error(`Storage upload failed: ${upload.error.message}`);
  await requireData(user.client.rpc("register_pdf_document", { p_document_id: documentId, p_course_id: courseId, p_filename: `router-${label}.pdf`, p_storage_path: storagePath, p_mime_type: "application/pdf", p_file_size: bytes.byteLength }), "document registration");
  const chunk = await requireData(user.client.from("document_chunks").insert({ document_id: documentId, page_start: 1, page_end: 1, heading_path: ["Router"], raw_content: "血圧は血管壁にかかる圧力である。", normalized_content: "血圧は血管壁にかかる圧力である", metadata: {} }).select("id").single(), "source chunk");
  return { documentId, chunkId: chunk.id, storagePath };
}

function decisionRow(user, courseId, knowledgeId, objectId) {
  return {
    user_id: user.id, course_id: courseId, knowledge_item_id: knowledgeId, router_version: "question-router-v1",
    selected_question_type: "cloze", alternative_question_types: ["atomic_qa"], routing_reason_codes: ["definition_recall"],
    taxonomy_version_snapshot: "medical-v1", used_taxonomy: true, used_fallback: false, requires_human_review: false,
    generation_preference_snapshot: "balanced", exam_type_snapshot: "cbt", manual_override: null,
    duplicate_action: "explicit_regeneration_required", existing_learning_object_id: objectId, decision_status: "previewed",
  };
}

async function verifyOwnerRoute(user, fixture) {
  const own = await requireData(user.client.from("question_route_decisions").select("router_version, selected_question_type, routing_reason_codes, taxonomy_version_snapshot, decision_status").eq("id", fixture.decisionId).single(), "own decision");
  assert(own.router_version === "question-router-v1" && own.selected_question_type === "cloze" && own.taxonomy_version_snapshot === "medical-v1", "routing snapshot must retain router, type, and taxonomy versions");
  const updated = await requireData(user.client.from("question_route_decisions").update({ decision_status: "generation_completed", learning_object_ids: [fixture.objectId] }).eq("id", fixture.decisionId).select("decision_status").single(), "own decision update");
  assert(updated.decision_status === "generation_completed", "owner must update its decision lifecycle");
  const signed = await user.client.storage.from("source-pdfs").createSignedUrl(fixture.storagePath, 60);
  assert(!signed.error && typeof signed.data.signedUrl === "string", "owner must create a signed URL for its PDF");
}

async function verifyCrossUser(owner, ownerFixture, actor, actorFixture) {
  const hidden = await actor.client.from("question_route_decisions").select("id").eq("id", ownerFixture.decisionId);
  assert(!hidden.error && hidden.data.length === 0, "foreign routing decisions must be invisible");
  const changed = await actor.client.from("question_route_decisions").update({ decision_status: "generation_failed" }).eq("id", ownerFixture.decisionId).select("id");
  assert(!changed.error && changed.data.length === 0, "foreign routing decisions must not be updateable");
  const forged = await actor.client.from("question_route_decisions").insert(decisionRow(actor, ownerFixture.courseId, ownerFixture.knowledgeId, actorFixture.objectId));
  assert(Boolean(forged.error), "forged user ID and foreign course/Knowledge Item must be rejected");
  const forgedObject = await actor.client.from("question_route_decisions").insert(decisionRow(actor, actorFixture.courseId, actorFixture.knowledgeId, ownerFixture.objectId));
  assert(Boolean(forgedObject.error), "a foreign Learning Object ID must not be linked to an owned route decision");
  const foreignObject = await actor.client.from("learning_objects").select("id").eq("id", ownerFixture.objectId);
  assert(!foreignObject.error && foreignObject.data.length === 0, "foreign Learning Objects must not enter duplicate control");
  const foreignGrounding = await actor.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: ownerFixture.objectId });
  assert(Boolean(foreignGrounding.error), "Grounding RPC must reject a foreign Learning Object");
  const foreignTaxonomy = await actor.client.rpc("backfill_own_medical_taxonomy_assignments");
  assert(!foreignTaxonomy.error, "owner-only backfill may run without touching foreign data");
  const leakedAssignment = await actor.client.from("knowledge_item_taxonomy_assignments").select("id").eq("knowledge_item_id", ownerFixture.knowledgeId);
  assert(!leakedAssignment.error && leakedAssignment.data.length === 0, "foreign taxonomy assignments must remain invisible");
  const signed = await actor.client.storage.from("source-pdfs").createSignedUrl(ownerFixture.storagePath, 60);
  assert(Boolean(signed.error), "foreign PDF signed URL creation must be rejected");
}

async function verifyEvents(owner, other, fixture) {
  await requireData(owner.client.rpc("record_product_event", eventPayload({ p_event_name: "question_route_previewed", p_course_id: fixture.courseId, p_knowledge_item_id: fixture.knowledgeId, p_properties: { router_version: "question-router-v1", selected_question_type: "cloze", reason_code: "definition_recall", used_taxonomy: true, used_fallback: false, generation_count: 0 } })), "route preview event");
  const forbidden = await owner.client.rpc("record_product_event", eventPayload({ p_event_name: "question_route_previewed", p_course_id: fixture.courseId, p_knowledge_item_id: fixture.knowledgeId, p_properties: { router_version: "question-router-v1", selected_question_type: "cloze", content: "forbidden" } }));
  assert(Boolean(forbidden.error), "content must be rejected from router events");
  const foreign = await other.client.rpc("record_product_event", eventPayload({ p_event_name: "learning_object_generation_started", p_course_id: fixture.courseId, p_knowledge_item_id: fixture.knowledgeId, p_properties: { router_version: "question-router-v1", selected_question_type: "cloze", reason_code: "definition_recall", used_taxonomy: true, used_fallback: false } }));
  assert(Boolean(foreign.error), "foreign entity events must be rejected");
  const retained = await requireData(owner.client.from("question_route_decisions").select("decision_status").eq("id", fixture.decisionId).single(), "decision after event failure");
  assert(retained.decision_status === "generation_completed", "event failures must not alter routing or generation state");
}

function eventPayload(overrides = {}) { return { p_event_name: "question_route_previewed", p_event_version: 1, p_occurred_at: new Date().toISOString(), p_source: "route_handler", p_route_key: "learning_object_list", p_course_id: null, p_document_id: null, p_knowledge_item_id: null, p_learning_object_id: null, p_prescription_id: null, p_study_session_id: null, p_review_log_id: null, p_feedback_id: null, p_idempotency_key: `router:${randomUUID()}`, p_properties: {}, p_app_version: null, ...overrides }; }
async function testUser(label) { const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }); const result = await client.auth.signUp({ email: `p6-p1-02-${label}-${randomUUID()}@example.test`, password: `P6-${randomUUID()}-aA1!` }); if (result.error || !result.data.user || !result.data.session) throw new Error("Local test user creation failed"); return { client, id: result.data.user.id }; }
async function requireData(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
