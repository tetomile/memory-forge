import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const repositoryRoot = new URL("../", import.meta.url);
const localStatus = readLocalStatus();
const supabaseUrl = localStatus.API_URL;
const anonKey = localStatus.ANON_KEY;

if (typeof supabaseUrl !== "string" || typeof anonKey !== "string") {
  throw new Error("Local Supabase API URL or anon key is unavailable");
}

await verifyFeedbackOwnership();
console.log("P6-03 local Supabase verification passed: feedback RPC ownership, RLS isolation, unique toggle, comment update, and snapshot metadata.");

function readLocalStatus() {
  const output = execFileSync("npx", ["supabase", "status", "--output", "json"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = JSON.parse(output);
  if (!parsed || typeof parsed !== "object") throw new Error("Local Supabase status is invalid");
  return parsed;
}

async function verifyFeedbackOwnership() {
  const owner = await createTestUser("owner");
  const other = await createTestUser("other");
  const fixture = await createOwnerFixture(owner);

  const inserted = await requireData(
    owner.client.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: fixture.object.id,
      p_feedback_type: "good_question",
      p_optional_comment: "",
      p_source_context: "answer_reveal",
      p_study_session_id: fixture.sessionId,
      p_review_log_id: null,
    }),
    "owner feedback creation",
  );
  assert(inserted.active === true && inserted.feedback?.feedback_type === "good_question", "owner must create feedback through the authenticated RPC");
  assert(inserted.feedback.learning_object_type === "atomic_qa", "feedback must snapshot Learning Object type");
  assert(inserted.feedback.grounding_status === "grounded", "feedback must snapshot grounding status without changing it");
  assert(inserted.feedback.course_id === fixture.course.id, "feedback must snapshot its course relationship");
  const goodFeedbackId = inserted.feedback.id;

  const ownerRead = await requireData(
    owner.client.from("learning_object_feedback")
      .select("id, feedback_type, optional_comment, learning_object_id, source_context")
      .eq("learning_object_id", fixture.object.id),
    "owner feedback select",
  );
  assert(ownerRead.length === 1 && ownerRead[0].id === goodFeedbackId, "owner must read only their feedback");

  const toggledOff = await requireData(
    owner.client.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: fixture.object.id,
      p_feedback_type: "good_question",
      p_optional_comment: "",
      p_source_context: "answer_reveal",
      p_study_session_id: fixture.sessionId,
      p_review_log_id: null,
    }),
    "duplicate feedback toggle",
  );
  assert(toggledOff.active === false, "repeating the same type must toggle the unique feedback off");
  const afterToggle = await requireData(
    owner.client.from("learning_object_feedback").select("id").eq("learning_object_id", fixture.object.id),
    "feedback select after toggle",
  );
  assert(afterToggle.length === 0, "toggle must not leave a duplicate feedback row");

  const wrong = await requireData(
    owner.client.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: fixture.object.id,
      p_feedback_type: "wrong",
      p_optional_comment: "",
      p_source_context: "question_detail",
      p_study_session_id: null,
      p_review_log_id: null,
    }),
    "wrong feedback creation",
  );
  const tooEasy = await requireData(
    owner.client.rpc("toggle_learning_object_feedback", {
      p_learning_object_id: fixture.object.id,
      p_feedback_type: "too_easy",
      p_optional_comment: "",
      p_source_context: "answer_reveal",
      p_study_session_id: fixture.sessionId,
      p_review_log_id: null,
    }),
    "second feedback type creation",
  );
  assert(wrong.active === true && tooEasy.active === true, "owner must be able to retain multiple different feedback types");

  const updated = await requireData(
    owner.client.rpc("update_learning_object_feedback_comment", {
      p_feedback_id: wrong.feedback.id,
      p_optional_comment: "PDFの根拠ページと答えが一致しません。",
    }),
    "owner feedback comment update",
  );
  assert(updated.optional_comment === "PDFの根拠ページと答えが一致しません。", "owner must update an optional comment");

  const crossRead = await other.client.from("learning_object_feedback")
    .select("id")
    .eq("learning_object_id", fixture.object.id);
  assert(!crossRead.error && crossRead.data.length === 0, "other user must not read owner feedback");
  const crossCreate = await other.client.rpc("toggle_learning_object_feedback", {
    p_learning_object_id: fixture.object.id,
    p_feedback_type: "wrong",
    p_optional_comment: "",
    p_source_context: "question_detail",
    p_study_session_id: null,
    p_review_log_id: null,
  });
  assert(Boolean(crossCreate.error), "other user must not create feedback for the owner Learning Object");
  const crossUpdate = await other.client.rpc("update_learning_object_feedback_comment", {
    p_feedback_id: wrong.feedback.id,
    p_optional_comment: "改ざん",
  });
  assert(Boolean(crossUpdate.error), "other user must not update owner feedback");
  const crossDelete = await other.client.rpc("delete_learning_object_feedback", { p_feedback_id: wrong.feedback.id });
  assert(Boolean(crossDelete.error), "other user must not delete owner feedback");

  const forgedInsert = await other.client.from("learning_object_feedback").insert({
    user_id: owner.id,
    learning_object_id: fixture.object.id,
    feedback_type: "duplicate",
    optional_comment: "",
    source_context: "question_detail",
    course_id: fixture.course.id,
    learning_object_type: "atomic_qa",
    learning_object_status: "approved",
    grounding_status: "grounded",
    user_edited: false,
  });
  assert(Boolean(forgedInsert.error), "direct forged feedback insert must be rejected");

  const directOwnerInsert = await owner.client.from("learning_object_feedback").insert({
    user_id: owner.id,
    learning_object_id: fixture.object.id,
    feedback_type: "duplicate",
    optional_comment: "browser-supplied snapshot must be rejected",
    source_context: "question_detail",
    course_id: fixture.course.id,
    learning_object_type: "atomic_qa",
    learning_object_status: "approved",
    grounding_status: "grounded",
    user_edited: false,
  });
  assert(Boolean(directOwnerInsert.error), "browser must not directly write analysis snapshots");

  const ownerAfterCrossAttempts = await requireData(
    owner.client.from("learning_object_feedback").select("id, feedback_type, optional_comment").eq("learning_object_id", fixture.object.id),
    "owner feedback integrity check",
  );
  assert(ownerAfterCrossAttempts.length === 2, "cross-user operations must not alter owner feedback");
  assert(ownerAfterCrossAttempts.some((row) => row.id === wrong.feedback.id && row.optional_comment === "PDFの根拠ページと答えが一致しません。"), "owner feedback comment must remain unchanged after cross-user attempts");
}

async function createTestUser(label) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const suffix = randomUUID();
  const email = `p6-feedback-${label}-${suffix}@example.test`;
  const password = `P6-${randomUUID()}-aA1!`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await client.auth.signUp({ email, password });
    if (!result.error && result.data.user && result.data.session) return { client, id: result.data.user.id };
    if (attempt < 4) await delay(750);
  }
  throw new Error("Local test user creation failed after retrying the local Auth service");
}

async function createOwnerFixture(owner) {
  const course = await requireData(
    owner.client.from("courses")
      .insert({ user_id: owner.id, title: "P6-03 Feedback verification", status: "active" })
      .select("id")
      .single(),
    "owner course creation",
  );
  const document = await createOwnerDocument(owner, course.id);
  const chunk = await requireData(
    owner.client.from("document_chunks")
      .insert({
        document_id: document.id,
        page_start: 1,
        page_end: 1,
        heading_path: ["P6-03 verification"],
        raw_content: "血圧は120mmHgです。",
        normalized_content: "血圧は120mmhgです",
        metadata: {},
      })
      .select("id")
      .single(),
    "source chunk creation",
  );
  const object = await createLearningObject(owner, course.id, document.id, chunk.id);
  const grounding = await requireData(
    owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: object.id }),
    "grounding revalidation",
  );
  assert(grounding.groundingStatus === "grounded", "fixture must be grounded to create a real study session");
  const sessionId = await requireData(
    owner.client.rpc("create_study_session", {
      p_course_id: course.id,
      p_mode: "minutes_5",
      p_session_type: "new",
      p_planned_minutes: 5,
      p_timezone: "Asia/Tokyo",
      p_learning_object_ids: [object.id],
    }),
    "study session creation",
  );
  return { course, document, chunk, object, sessionId };
}

async function createOwnerDocument(owner, courseId) {
  const id = randomUUID();
  const path = `${owner.id}/${courseId}/${id}/source.pdf`;
  const upload = await owner.client.storage.from("source-pdfs").upload(
    path,
    new Blob(["%PDF-1.4\n% P6-03 verification\n"], { type: "application/pdf" }),
    { contentType: "application/pdf", upsert: false },
  );
  if (upload.error) throw new Error(`Private test PDF upload failed: ${upload.error.message}`);
  await requireData(
    owner.client.rpc("register_pdf_document", {
      p_document_id: id,
      p_course_id: courseId,
      p_filename: "p6-03-verification.pdf",
      p_storage_path: path,
      p_mime_type: "application/pdf",
      p_file_size: 31,
    }),
    "document registration",
  );
  await requireData(
    owner.client.from("documents")
      .update({ page_count: 1, extraction_status: "completed", ocr_status: "not_required" })
      .eq("id", id)
      .select("id")
      .single(),
    "document extraction completion",
  );
  return { id, path };
}

async function createLearningObject(owner, courseId, documentId, chunkId) {
  const knowledge = await requireData(
    owner.client.from("knowledge_items")
      .insert({
        course_id: courseId,
        title: "P6-03 feedback item",
        description: "Quality feedback verification item",
        category: "definition",
        importance: "important",
        estimated_difficulty: 0.2,
        ai_confidence: 0.9,
        source_document_id: documentId,
        source_page_start: 1,
        source_page_end: 1,
        source_excerpt: "血圧は120mmHgです。",
        source_chunk_ids: [chunkId],
        hierarchy_level: "concept",
        hierarchy_path: ["P6-03 verification"],
        normalized_title: "p6-03-feedback-item",
        status: "approved",
      })
      .select("id")
      .single(),
    "Knowledge Item creation",
  );
  return requireData(
    owner.client.from("learning_objects")
      .insert({
        knowledge_item_id: knowledge.id,
        type: "atomic_qa",
        prompt: "この測定値を何と呼びますか",
        answer: "血圧",
        accepted_answers: [],
        explanation: "元PDFの根拠に基づく説明です。",
        importance: "important",
        estimated_difficulty: 0.2,
        ai_confidence: 0.9,
        validation_status: "valid",
        source_document_id: documentId,
        source_page_start: 1,
        source_page_end: 1,
        source_excerpt: "血圧は120mmHgです。",
        source_chunk_ids: [chunkId],
        status: "approved",
        normalized_prompt: "この測定値を何と呼びますか",
        normalized_answer: "血圧",
      })
      .select("id")
      .single(),
    "Learning Object creation",
  );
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

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
