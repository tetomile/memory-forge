import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const repositoryRoot = new URL("../", import.meta.url);
const status = readLocalStatus();
if (typeof status.API_URL !== "string" || typeof status.ANON_KEY !== "string") throw new Error("Local Supabase API URL or anon key is unavailable");

await verifyDailyPrescriptionOwnership();
console.log("P6-04 local Supabase verification passed: daily prescription snapshot cache, profile invalidation, RLS/RPC isolation, and rated-session completion sync.");

function readLocalStatus() {
  const output = execFileSync("npx", ["supabase", "status", "--output", "json"], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const parsed = JSON.parse(output);
  if (!parsed || typeof parsed !== "object") throw new Error("Local Supabase status is invalid");
  return parsed;
}

async function verifyDailyPrescriptionOwnership() {
  const owner = await createTestUser("owner");
  const other = await createTestUser("other");
  const fixture = await createFixture(owner);
  const input = prescriptionInput(fixture, "p6-04-input-v1", fixture.profile.profile_version);

  const saved = await requireData(owner.client.rpc("save_study_prescription", input), "owner prescription save");
  assert(saved.reused === false && typeof saved.prescriptionId === "string", "owner must create a prescription through the authenticated RPC");
  const reused = await requireData(owner.client.rpc("save_study_prescription", input), "owner prescription cache reuse");
  assert(reused.reused === true && reused.prescriptionId === saved.prescriptionId, "the same input must reuse its immutable snapshot");

  const ownPlan = await requireData(owner.client.from("study_prescriptions").select("id, course_id, profile_version, started_at, completed_at").eq("id", saved.prescriptionId).single(), "owner prescription select");
  assert(ownPlan.course_id === fixture.course.id && ownPlan.profile_version === fixture.profile.profile_version, "owner must read their saved profile-bound prescription");
  const ownItems = await requireData(owner.client.from("study_prescription_items").select("learning_object_id, reason_codes, completed_at").eq("prescription_id", saved.prescriptionId), "owner prescription item select");
  assert(ownItems.length === 1 && ownItems[0].learning_object_id === fixture.object.id, "saved prescription must contain only its approved grounded object");

  const crossRead = await other.client.from("study_prescriptions").select("id").eq("id", saved.prescriptionId);
  assert(!crossRead.error && crossRead.data.length === 0, "other user must not read the owner prescription");
  const crossItemRead = await other.client.from("study_prescription_items").select("id").eq("prescription_id", saved.prescriptionId);
  assert(!crossItemRead.error && crossItemRead.data.length === 0, "other user must not read the owner prescription items");
  const crossStart = await other.client.rpc("start_study_prescription", { p_prescription_id: saved.prescriptionId });
  assert(Boolean(crossStart.error), "other user must not start the owner prescription");
  const crossDelete = await other.client.rpc("delete_study_prescription", { p_prescription_id: saved.prescriptionId });
  assert(Boolean(crossDelete.error), "other user must not delete the owner prescription");
  const foreignCourse = await other.client.rpc("save_study_prescription", input);
  assert(Boolean(foreignCourse.error), "other user must not create a prescription for the owner course");
  const forgedInsert = await other.client.from("study_prescriptions").insert({ user_id: owner.id, course_id: fixture.course.id, prescription_date: input.p_prescription_date, timezone: "Asia/Tokyo", profile_version: 1, algorithm_version: "forged", input_fingerprint: "forged", plan_status: "on_track", daily_study_minutes: 30, estimated_minutes: 0, estimated_seconds: 0, available_seconds: 1800, due_count: 0, overdue_count: 0, new_count: 0, deferred_due_count: 0, priority_topics: [], seven_day_forecast: emptyForecast() });
  assert(Boolean(forgedInsert.error), "direct user_id forged prescription insert must be rejected");

  const staleProfile = await owner.client.rpc("save_study_prescription", { ...input, p_input_fingerprint: "p6-04-stale-profile", p_profile_version: fixture.profile.profile_version + 9 });
  assert(Boolean(staleProfile.error), "the RPC must reject a forged profile version");

  const started = await requireData(owner.client.rpc("start_study_prescription", { p_prescription_id: saved.prescriptionId }), "owner prescription start");
  assert(started.reused === false && typeof started.sessionId === "string", "owner must start an owner-scoped session from the prescription");
  const session = await requireData(owner.client.from("study_sessions").select("id, prescription_id, planned_minutes, total_items").eq("id", started.sessionId).single(), "linked session select");
  assert(session.prescription_id === saved.prescriptionId && session.total_items === 1, "started session must be linked to its prescription and saved item count");
  const sessionItem = await requireData(owner.client.from("study_session_items").select("id").eq("study_session_id", started.sessionId).single(), "linked session item select");

  await requireData(owner.client.rpc("record_study_review", {
    p_session_id: started.sessionId,
    p_session_item_id: sessionItem.id,
    p_learning_object_id: fixture.object.id,
    p_rating: "good",
    p_user_answer: "血圧",
    p_automatic_judgement: true,
    p_user_corrected_judgement: null,
    p_response_time_ms: 21_000,
    p_confidence_level: 4,
    p_hint_used: false,
    p_idempotency_key: randomUUID(),
    p_reviewed_at: new Date().toISOString(),
    p_next_card: nextCard(),
    p_retrievability: 0.9,
  }), "rated answer persistence");
  const completedItem = await requireData(owner.client.from("study_prescription_items").select("completed_at").eq("prescription_id", saved.prescriptionId).single(), "prescription completion sync");
  const completedPlan = await requireData(owner.client.from("study_prescriptions").select("completed_at").eq("id", saved.prescriptionId).single(), "prescription parent completion sync");
  assert(completedItem.completed_at !== null && completedPlan.completed_at !== null, "only the existing rated-answer RPC must mark prescription completion");

  const updatedProfile = await requireData(owner.client.from("course_study_profiles").update({ daily_study_minutes: 40 }).eq("course_id", fixture.course.id).select("profile_version").single(), "profile update");
  assert(updatedProfile.profile_version === fixture.profile.profile_version + 1, "profile update must increment its version");
  const staleAfterUpdate = await owner.client.rpc("save_study_prescription", { ...input, p_input_fingerprint: "p6-04-profile-change", p_profile_version: fixture.profile.profile_version });
  assert(Boolean(staleAfterUpdate.error), "a prior profile version must not create a new prescription after profile changes");
  const regenerated = await requireData(owner.client.rpc("save_study_prescription", prescriptionInput(fixture, "p6-04-input-v2", updatedProfile.profile_version, 40)), "profile-version regenerated prescription");
  assert(regenerated.reused === false && regenerated.prescriptionId !== saved.prescriptionId, "a current profile version must create a new snapshot");
}

function prescriptionInput(fixture, fingerprint, profileVersion, dailyStudyMinutes = 30) {
  return {
    p_course_id: fixture.course.id,
    p_prescription_date: new Date().toISOString().slice(0, 10),
    p_timezone: "Asia/Tokyo",
    p_profile_version: profileVersion,
    p_algorithm_version: "p6-04-local-verification",
    p_input_fingerprint: fingerprint,
    p_plan_status: "on_track",
    p_exam_date: "2026-12-31",
    p_days_until_exam: 171,
    p_daily_study_minutes: dailyStudyMinutes,
    p_estimated_minutes: 1,
    p_estimated_seconds: 55,
    p_available_seconds: dailyStudyMinutes * 60,
    p_due_count: 0,
    p_overdue_count: 0,
    p_new_count: 1,
    p_deferred_due_count: 0,
    p_priority_topics: [{ chapter: "P6-04 verification", itemCount: 1 }],
    p_seven_day_forecast: emptyForecast(),
    p_items: [{ learning_object_id: fixture.object.id, queue_type: "new_learning", queue_order: 1, estimated_seconds: 55, reason_codes: ["essential", "new_item_needed"], due_at_snapshot: null, overdue_seconds_snapshot: 0, importance_snapshot: "essential", knowledge_item_id: fixture.knowledge.id, chapter_snapshot: "P6-04 verification", is_new: true }],
  };
}

function emptyForecast() {
  return Array.from({ length: 7 }, (_, index) => ({ date: `2026-07-${String(index + 13).padStart(2, "0")}`, dueReviewCount: 0, estimatedReviewMinutes: 0, expectedNewCount: 0, expectedTotalMinutes: 0, isApproximation: false }));
}

function nextCard() {
  const reviewedAt = new Date().toISOString();
  return { fsrsState: "learning", dueAt: new Date(Date.now() + 86_400_000).toISOString(), stability: 1, difficulty: 5, lastReviewedAt: reviewedAt, scheduledDays: 1, elapsedDays: 0, learningSteps: 0, reps: 1, lapses: 0 };
}

async function createTestUser(label) {
  const client = createClient(status.API_URL, status.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const email = `p6-prescription-${label}-${randomUUID()}@example.test`;
  const password = `P6-${randomUUID()}-aA1!`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await client.auth.signUp({ email, password });
    if (!result.error && result.data.user && result.data.session) return { client, id: result.data.user.id };
    if (attempt < 4) await delay(750);
  }
  throw new Error("Local test user creation failed after retrying the local Auth service");
}

async function createFixture(owner) {
  const course = await requireData(owner.client.from("courses").insert({ user_id: owner.id, title: "P6-04 Prescription verification", status: "active" }).select("id").single(), "owner course creation");
  const profile = await requireData(owner.client.from("course_study_profiles").insert({ course_id: course.id, user_id: owner.id, learning_mode: "medicine", exam_type: "cbt", learner_level: "beginner", exam_date: "2026-12-31", daily_study_minutes: 30, goal: "P6-04 verification", generation_preference: "exam_focused" }).select("profile_version").single(), "course profile creation");
  const document = await createDocument(owner, course.id);
  const chunk = await requireData(owner.client.from("document_chunks").insert({ document_id: document.id, page_start: 1, page_end: 1, heading_path: ["P6-04 verification"], raw_content: "血圧は120mmHgです。", normalized_content: "血圧は120mmhgです", metadata: {} }).select("id").single(), "source chunk creation");
  const knowledge = await requireData(owner.client.from("knowledge_items").insert({ course_id: course.id, title: "P6-04 verification", description: "Daily prescription verification", category: "mechanism", importance: "essential", estimated_difficulty: 0.2, ai_confidence: 0.9, source_document_id: document.id, source_page_start: 1, source_page_end: 1, source_excerpt: "血圧は120mmHgです。", source_chunk_ids: [chunk.id], hierarchy_level: "concept", hierarchy_path: ["P6-04 verification"], normalized_title: "p6-04-verification", status: "approved" }).select("id").single(), "Knowledge Item creation");
  const object = await requireData(owner.client.from("learning_objects").insert({ knowledge_item_id: knowledge.id, type: "atomic_qa", prompt: "この測定値を何と呼びますか", answer: "血圧", accepted_answers: [], explanation: "元PDFの根拠に基づく説明です。", importance: "essential", estimated_difficulty: 0.2, ai_confidence: 0.9, validation_status: "valid", source_document_id: document.id, source_page_start: 1, source_page_end: 1, source_excerpt: "血圧は120mmHgです。", source_chunk_ids: [chunk.id], status: "approved", normalized_prompt: "この測定値を何と呼びますか", normalized_answer: "血圧" }).select("id").single(), "Learning Object creation");
  const grounding = await requireData(owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }), "grounding revalidation");
  assert(grounding.groundingStatus === "grounded", "fixture must be grounded for daily prescription creation");
  return { course, profile, document, chunk, knowledge, object };
}

async function createDocument(owner, courseId) {
  const id = randomUUID();
  const path = `${owner.id}/${courseId}/${id}/source.pdf`;
  const upload = await owner.client.storage.from("source-pdfs").upload(path, new Blob(["%PDF-1.4\n% P6-04 verification\n"], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
  if (upload.error) throw new Error(`Private test PDF upload failed: ${upload.error.message}`);
  await requireData(owner.client.rpc("register_pdf_document", { p_document_id: id, p_course_id: courseId, p_filename: "p6-04-verification.pdf", p_storage_path: path, p_mime_type: "application/pdf", p_file_size: 31 }), "document registration");
  await requireData(owner.client.from("documents").update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" }).eq("id", id).select("id").single(), "document extraction completion");
  return { id, path };
}

async function requireData(operation, label) {
  const result = await operation;
  if (result.error) throw new Error(`${label} failed: ${result.error.message}`);
  if (result.data === null || result.data === undefined) throw new Error(`${label} returned no data`);
  return result.data;
}

function assert(condition, message) { if (!condition) throw new Error(message); }
function delay(milliseconds) { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }
