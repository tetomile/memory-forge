import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const root = new URL("../", import.meta.url);
const status = localStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string" || typeof status.SERVICE_ROLE_KEY !== "string") {
  throw new Error("Local Supabase API, anon, or service-role credentials are unavailable");
}
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const owner = await testUser("owner");
const other = await testUser("other");
const fixture = await createFixture(owner);
await verifyRegistry(owner);
await verifyBackfillAndAssignments(owner, other, admin, fixture);
await verifyAutomaticLabels(owner, other);
await verifyEvents(owner, other, fixture);
console.log("P6-P1-01 local Supabase verification passed: 63 active terms, idempotent medical-only backfill, deterministic automatic item labels, user-label protection, Sample Course classifications, primary rules, inactive-term rejection, RLS/RPC isolation, summary, and Product Event failure isolation.");

function localStatus() {
  const cli = new URL("../node_modules/supabase/dist/supabase.js", import.meta.url);
  const output = execFileSync(process.execPath, [cli.pathname, "status", "--output", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const value = JSON.parse(output);
  if (!value || typeof value !== "object") throw new Error("Local Supabase status is invalid");
  return value;
}

async function verifyRegistry(owner) {
  const terms = await requireData(owner.client.from("medical_taxonomy_terms").select("id, taxonomy_version, dimension, code, is_active"), "active taxonomy terms");
  assert(terms.length === 63 && terms.every((term) => term.taxonomy_version === "medical-v1" && term.is_active), "authenticated users must read exactly 63 active medical-v1 terms");
  const directInsert = await owner.client.from("medical_taxonomy_terms").insert({ taxonomy_version: "medical-v1", dimension: "knowledge_kind", code: "forged", label_ja: "偽装", label_en: "Forged", sort_order: 999 });
  assert(Boolean(directInsert.error), "authenticated clients must not mutate the registry");
}

async function verifyBackfillAndAssignments(owner, other, adminClient, fixture) {
  const first = await requireData(owner.client.rpc("backfill_own_medical_taxonomy_assignments"), "medical backfill");
  const second = await requireData(owner.client.rpc("backfill_own_medical_taxonomy_assignments"), "medical backfill retry");
  assert(first.insertedCount === 3 && second.insertedCount === 0, "backfill must map only definition, cause, and number and be idempotent");
  const generic = await owner.client.from("knowledge_item_taxonomy_assignments").select("id").eq("knowledge_item_id", fixture.genericKnowledgeId);
  assert(!generic.error && generic.data.length === 0, "generic courses must remain unclassified");

  const own = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("id, knowledge_item_id, assignment_source, review_status, dimension, taxonomy_term_id"), "owner assignments");
  assert(own.length === 3 && own.every((row) => row.assignment_source === "deterministic_backfill"), "backfill assignments must retain their source");
  const crossRead = await other.client.from("knowledge_item_taxonomy_assignments").select("id").in("knowledge_item_id", fixture.medicalKnowledgeIds);
  assert(!crossRead.error && crossRead.data.length === 0, "other users must not read owner assignments");
  const forgedInsert = await other.client.from("knowledge_item_taxonomy_assignments").insert({ user_id: owner.id, knowledge_item_id: fixture.medicalKnowledgeIds[0], taxonomy_term_id: own[0].taxonomy_term_id, dimension: "knowledge_kind", assignment_role: "primary", assignment_source: "user", review_status: "confirmed", confidence: 1 });
  assert(Boolean(forgedInsert.error), "direct forged assignment insert must be denied");

  const terms = await requireData(owner.client.from("medical_taxonomy_terms").select("id, dimension, code"), "taxonomy term lookup");
  const term = (dimension, code) => {
    const value = terms.find((candidate) => candidate.dimension === dimension && candidate.code === code);
    if (!value) throw new Error(`Missing taxonomy term ${dimension}:${code}`);
    return value;
  };
  const definitionId = fixture.medicalKnowledgeIds[0];
  const duplicate = await owner.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: definitionId, p_taxonomy_term_id: term("knowledge_kind", "procedure").id, p_assignment_role: "primary", p_replace_primary: false });
  assert(Boolean(duplicate.error), "a second effective primary must be rejected");
  await requireData(owner.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: definitionId, p_taxonomy_term_id: term("knowledge_kind", "procedure").id, p_assignment_role: "primary", p_replace_primary: true }), "primary replacement");
  const foreignRpc = await other.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: definitionId, p_taxonomy_term_id: term("organ_system", "cardiovascular").id, p_assignment_role: "primary", p_replace_primary: true });
  assert(Boolean(foreignRpc.error), "other users must not change owner assignments through RPC");

  const causeAssignment = own.find((row) => row.knowledge_item_id === fixture.medicalKnowledgeIds[1]);
  const numberAssignment = own.find((row) => row.knowledge_item_id === fixture.medicalKnowledgeIds[2]);
  if (!causeAssignment || !numberAssignment) throw new Error("Suggested backfill assignments are missing");
  await requireData(owner.client.rpc("review_own_medical_taxonomy_assignment", { p_assignment_id: causeAssignment.id, p_review_status: "confirmed" }), "suggested confirmation");
  await requireData(owner.client.rpc("review_own_medical_taxonomy_assignment", { p_assignment_id: numberAssignment.id, p_review_status: "rejected" }), "suggested rejection");
  const foreignReview = await other.client.rpc("review_own_medical_taxonomy_assignment", { p_assignment_id: causeAssignment.id, p_review_status: "rejected" });
  assert(Boolean(foreignReview.error), "other users must not review owner suggestions");

  for (const sampleItemId of fixture.medicalKnowledgeIds) {
    for (const assignment of [
      ["discipline", "physiology", "primary"], ["organ_system", "cardiovascular", "primary"],
      ["knowledge_kind", "physiology_relationship", "primary"], ["clinical_task", "explain_mechanism", "primary"],
      ["exam_relevance", "cbt", "secondary"],
    ]) await requireData(owner.client.rpc("assign_own_sample_medical_taxonomy", { p_knowledge_item_id: sampleItemId, p_dimension: assignment[0], p_code: assignment[1], p_assignment_role: assignment[2] }), "sample taxonomy assignment");
  }
  const sampleAssignments = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("id, knowledge_item_id, dimension, assignment_source, review_status").in("knowledge_item_id", fixture.medicalKnowledgeIds), "sample assignment read");
  const effectiveSampleAssignments = sampleAssignments.filter((row) => row.review_status !== "rejected");
  assert(effectiveSampleAssignments.length === 65 && new Set(effectiveSampleAssignments.map((row) => row.knowledge_item_id)).size === 13 && effectiveSampleAssignments.every((row) => row.assignment_source === "sample_template" && row.review_status === "confirmed"), "all 13 sample items must have five confirmed template classifications");

  const inactive = term("clinical_task", "assess_safety");
  await requireData(adminClient.from("medical_taxonomy_terms").update({ is_active: false }).eq("id", inactive.id).select("id").single(), "disable taxonomy term");
  try {
    const inactiveUse = await owner.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: definitionId, p_taxonomy_term_id: inactive.id, p_assignment_role: "primary", p_replace_primary: true });
    assert(Boolean(inactiveUse.error), "inactive taxonomy terms must be rejected");
  } finally {
    await requireData(adminClient.from("medical_taxonomy_terms").update({ is_active: true }).eq("id", inactive.id).select("id").single(), "restore taxonomy term");
  }
  const summary = await requireData(owner.client.rpc("get_own_medical_taxonomy_summary", { p_course_id: fixture.medicalCourseId }), "taxonomy summary");
  assert(summary.classifiedCount >= 3 && summary.suggestedPendingCount === 0 && typeof summary.organSystemCounts === "object", "summary must report classification coverage, not mastery");
  const foreignSummary = await other.client.rpc("get_own_medical_taxonomy_summary", { p_course_id: fixture.medicalCourseId });
  assert(Boolean(foreignSummary.error), "other users must not read an owner course summary");
}

async function verifyEvents(owner, other, fixture) {
  const before = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("id").eq("knowledge_item_id", fixture.medicalKnowledgeIds[0]), "event isolation before");
  await requireData(owner.client.rpc("record_product_event", eventPayload({ p_event_name: "medical_taxonomy_viewed", p_course_id: fixture.medicalCourseId, p_properties: { taxonomy_version: "medical-v1" } })), "taxonomy viewed event");
  const invalid = await owner.client.rpc("record_product_event", eventPayload({ p_event_name: "medical_taxonomy_viewed", p_course_id: fixture.medicalCourseId, p_properties: { taxonomy_version: "medical-v1", content: "forbidden" } }));
  assert(Boolean(invalid.error), "content properties must be rejected");
  const foreign = await other.client.rpc("record_product_event", eventPayload({ p_event_name: "medical_taxonomy_assignment_added", p_course_id: fixture.medicalCourseId, p_knowledge_item_id: fixture.medicalKnowledgeIds[0], p_properties: { taxonomy_version: "medical-v1", dimension: "knowledge_kind", term_code: "definition", assignment_source: "user", review_status: "confirmed" } }));
  assert(Boolean(foreign.error), "other users must not record taxonomy events against owner entities");
  const after = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("id").eq("knowledge_item_id", fixture.medicalKnowledgeIds[0]), "event isolation after");
  assert(after.length === before.length, "event failures must not alter taxonomy domain data");
}

async function verifyAutomaticLabels(owner, other) {
  const course = await requireData(owner.client.from("courses").insert({ user_id: owner.id, title: "Automatic taxonomy verification", subject: "腎臓", learning_mode: "medicine", status: "active" }).select("id").single(), "automatic taxonomy course");
  const source = await createSource(owner, course.id, "automatic");
  const item = await requireData(owner.client.from("knowledge_items").insert({
    ...knowledgeRow(course.id, source, "mechanism", "automatic-heart"),
    title: "心不全での腎血流とACE阻害薬",
    description: "心不全では腎血流が低下する。",
    source_excerpt: "心不全では腎血流が低下する。ACE阻害薬は後負荷を下げる。",
    status: "draft",
  }).select("id, status").single(), "automatic taxonomy Knowledge Item");
  const assignmentInput = [
    { dimension: "organ_system", code: "cardiovascular", assignmentRole: "primary", confidence: 0.95 },
    { dimension: "organ_system", code: "renal_urinary", assignmentRole: "secondary", confidence: 0.87 },
    { dimension: "discipline", code: "pharmacology", assignmentRole: "primary", confidence: 0.95 },
  ];
  const first = await requireData(owner.client.rpc("persist_own_automatic_medical_taxonomy", { p_knowledge_item_id: item.id, p_assignments: assignmentInput, p_mark_needs_review: false }), "automatic taxonomy save");
  const retry = await requireData(owner.client.rpc("persist_own_automatic_medical_taxonomy", { p_knowledge_item_id: item.id, p_assignments: assignmentInput, p_mark_needs_review: false }), "automatic taxonomy retry");
  assert(first.insertedCount === 3 && retry.insertedCount === 0, "automatic labels must be idempotent");
  const labels = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("assignment_source, review_status, confidence, dimension, assignment_role, term:medical_taxonomy_terms!knowledge_item_taxonomy_assignments_taxonomy_term_id_fkey(code)").eq("knowledge_item_id", item.id), "automatic taxonomy labels");
  assert(labels.length === 3 && labels.every((row) => row.assignment_source === "generation" && row.review_status === "suggested"), "automatic labels must retain generated suggested provenance");
  assert(labels.some((row) => row.dimension === "organ_system" && row.assignment_role === "primary" && row.term.code === "cardiovascular"), "cardiovascular must be the primary item label");
  assert(labels.some((row) => row.dimension === "organ_system" && row.assignment_role === "secondary" && row.term.code === "renal_urinary"), "cross-system renal label must remain secondary");

  const terms = await requireData(owner.client.from("medical_taxonomy_terms").select("id, dimension, code").eq("taxonomy_version", "medical-v1"), "automatic taxonomy term lookup");
  const renal = terms.find((term) => term.dimension === "organ_system" && term.code === "renal_urinary");
  if (!renal) throw new Error("Missing renal taxonomy term");
  await requireData(owner.client.rpc("upsert_own_medical_taxonomy_assignment", { p_knowledge_item_id: item.id, p_taxonomy_term_id: renal.id, p_assignment_role: "primary", p_replace_primary: true }), "manual automatic-label replacement");
  await requireData(owner.client.rpc("persist_own_automatic_medical_taxonomy", { p_knowledge_item_id: item.id, p_assignments: assignmentInput, p_mark_needs_review: false }), "automatic retry after manual replacement");
  const primaryAfterManual = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("assignment_source, assignment_role, term:medical_taxonomy_terms!knowledge_item_taxonomy_assignments_taxonomy_term_id_fkey(code)").eq("knowledge_item_id", item.id).eq("dimension", "organ_system").eq("assignment_role", "primary").single(), "manual automatic-label primary");
  assert(primaryAfterManual.assignment_source === "user" && primaryAfterManual.term.code === "renal_urinary", "manual labels must survive automatic retries");

  const foreign = await other.client.rpc("persist_own_automatic_medical_taxonomy", { p_knowledge_item_id: item.id, p_assignments: assignmentInput, p_mark_needs_review: false });
  assert(Boolean(foreign.error), "other users must not apply automatic labels to foreign Knowledge Items");

  const unknown = await requireData(owner.client.from("knowledge_items").insert({ ...knowledgeRow(course.id, source, "other", "automatic-unclassified"), title: "学習計画", description: "復習時間を調整する。", source_excerpt: "毎日短時間で復習する。", status: "draft" }).select("id").single(), "unclassified Knowledge Item");
  await requireData(owner.client.rpc("persist_own_automatic_medical_taxonomy", { p_knowledge_item_id: unknown.id, p_assignments: [], p_mark_needs_review: true }), "unclassified taxonomy review");
  const unclassified = await requireData(owner.client.from("knowledge_items").select("status").eq("id", unknown.id).single(), "unclassified status");
  const unclassifiedLabels = await requireData(owner.client.from("knowledge_item_taxonomy_assignments").select("id").eq("knowledge_item_id", unknown.id), "unclassified labels");
  assert(unclassified.status === "needs_review" && unclassifiedLabels.length === 0, "unsupported content must remain unclassified and need review");
}

async function createFixture(owner) {
  const reservation = await requireData(owner.client.rpc("reserve_own_sample_course"), "sample course reservation");
  const medicalCourseId = reservation[0].course_id;
  const genericCourse = await requireData(owner.client.from("courses").insert({ user_id: owner.id, title: "Generic taxonomy verification", learning_mode: "general", status: "active" }).select("id").single(), "generic course");
  const medicalSource = await createSource(owner, medicalCourseId, "medical");
  const genericSource = await createSource(owner, genericCourse.id, "generic");
  const categories = ["definition", "cause", "number", ...Array.from({ length: 10 }, () => "feature")];
  const medical = await requireData(owner.client.from("knowledge_items").insert(categories.map((category, index) => knowledgeRow(medicalCourseId, medicalSource, category, `medical-${index}`))).select("id"), "medical Knowledge Items");
  const generic = await requireData(owner.client.from("knowledge_items").insert(knowledgeRow(genericCourse.id, genericSource, "definition", "generic-0")).select("id").single(), "generic Knowledge Item");
  return { medicalCourseId, genericCourseId: genericCourse.id, medicalKnowledgeIds: medical.map((row) => row.id), genericKnowledgeId: generic.id };
}

async function createSource(owner, courseId, label) {
  const documentId = randomUUID();
  const path = `${owner.id}/${courseId}/${documentId}/${label}.pdf`;
  const bytes = new TextEncoder().encode(`%PDF-1.4\n% ${label} taxonomy verification\n`);
  const upload = await owner.client.storage.from("source-pdfs").upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf" });
  if (upload.error) throw new Error(`Source upload failed: ${upload.error.message}`);
  await requireData(owner.client.rpc("register_pdf_document", { p_document_id: documentId, p_course_id: courseId, p_filename: `${label}.pdf`, p_storage_path: path, p_mime_type: "application/pdf", p_file_size: bytes.byteLength }), "document registration");
  const chunk = await requireData(owner.client.from("document_chunks").insert({ document_id: documentId, page_start: 1, page_end: 1, heading_path: ["分類検証"], raw_content: "分類検証の根拠文章です。", normalized_content: "分類検証の根拠文章です", metadata: {} }).select("id").single(), "source chunk");
  return { documentId, chunkId: chunk.id };
}

function knowledgeRow(courseId, source, category, key) { return { course_id: courseId, title: `分類検証 ${key}`, description: "分類検証", category, importance: "standard", estimated_difficulty: 0.3, ai_confidence: 1, source_document_id: source.documentId, source_page_start: 1, source_page_end: 1, source_excerpt: "分類検証の根拠文章です。", source_chunk_ids: [source.chunkId], hierarchy_level: "concept", hierarchy_path: ["分類検証"], normalized_title: key, status: "approved", provider_item_key: key }; }
function eventPayload(overrides = {}) { return { p_event_name: "medical_taxonomy_viewed", p_event_version: 1, p_occurred_at: new Date().toISOString(), p_source: "route_handler", p_route_key: "learning_object_list", p_course_id: null, p_document_id: null, p_knowledge_item_id: null, p_learning_object_id: null, p_prescription_id: null, p_study_session_id: null, p_review_log_id: null, p_feedback_id: null, p_idempotency_key: `taxonomy:${randomUUID()}`, p_properties: { taxonomy_version: "medical-v1" }, p_app_version: null, ...overrides }; }
async function testUser(label) { const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }); const result = await client.auth.signUp({ email: `p6-p1-01-${label}-${randomUUID()}@example.test`, password: `P6-${randomUUID()}-aA1!` }); if (result.error || !result.data.user || !result.data.session) throw new Error("Local test user creation failed"); return { client, id: result.data.user.id }; }
async function requireData(operation, label) { const result = await operation; if (result.error) throw new Error(`${label} failed: ${result.error.message}`); if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`); return result.data; }
function assert(condition, message) { if (!condition) throw new Error(message); }
