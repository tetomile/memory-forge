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

await verifyGroundingOwnership();
console.log("P6-02 local Supabase verification passed: grounding RPC, RLS, Storage ownership, and grounded-only queue.");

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

async function verifyGroundingOwnership() {
  const owner = await createTestUser("owner");
  const other = await createTestUser("other");
  const course = await requireData(
    owner.client.from("courses")
      .insert({ user_id: owner.id, title: "P6-02 Grounding verification", status: "active" })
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
        heading_path: ["P6-02 verification"],
        raw_content: "血圧は120mmHgです。血圧値測定。",
        normalized_content: "血圧は120mmhgです血圧値測定",
        metadata: {},
      })
      .select("id")
      .single(),
    "source chunk creation",
  );

  const grounded = await createLearningObject(owner, course.id, document.id, chunk.id, "血圧", "grounded");
  const firstCheck = await requireData(
    owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: grounded.id }),
    "owner grounding revalidation",
  );
  assert(firstCheck.groundingStatus === "grounded", "owner object must become grounded");
  assert(firstCheck.groundingVersion === 1, "first grounding version must be 1");

  const lexicalVariant = await createLearningObject(owner, course.id, document.id, chunk.id, "血圧値測定法", "lexical");
  const lexicalCheck = await requireData(
    owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: lexicalVariant.id }),
    "lexical-variant grounding revalidation",
  );
  assert(lexicalCheck.groundingStatus === "grounded", "deterministic Japanese bigram support must be usable in the database");

  const ownerSigned = await owner.client.storage.from("source-pdfs").createSignedUrl(document.path, 300);
  assert(!ownerSigned.error && typeof ownerSigned.data?.signedUrl === "string", "owner must receive a finite signed PDF URL");
  assert(ownerSigned.data.signedUrl.includes("/object/sign/source-pdfs/"), "owner signed URL must be a private object URL");

  const crossRead = await other.client.from("learning_objects").select("id").eq("id", grounded.id);
  assert(!crossRead.error && crossRead.data.length === 0, "other user must not read the owner Learning Object");
  const crossRpc = await other.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: grounded.id });
  assert(Boolean(crossRpc.error), "other user must not run the owner grounding RPC");
  const crossSigned = await other.client.storage.from("source-pdfs").createSignedUrl(document.path, 300);
  assert(Boolean(crossSigned.error), "other user must not receive the owner signed PDF URL");

  const directGroundingWrite = await owner.client.from("learning_objects")
    .update({ grounding_status: "grounded" })
    .eq("id", grounded.id)
    .select("id");
  assert(Boolean(directGroundingWrite.error), "client must not write grounding_status directly");

  const studySession = await owner.client.rpc("create_study_session", {
    p_course_id: course.id,
    p_mode: "minutes_5",
    p_session_type: "new",
    p_planned_minutes: 5,
    p_timezone: "Asia/Tokyo",
    p_learning_object_ids: [grounded.id],
  });
  assert(!studySession.error && typeof studySession.data === "string", "approved grounded object must enter a study session");

  const edited = await requireData(
    owner.client.from("learning_objects")
      .update({ explanation: "編集後の説明です。" })
      .eq("id", grounded.id)
      .select("grounding_status, grounding_flags, grounding_checked_at")
      .single(),
    "owner Learning Object edit",
  );
  assert(edited.grounding_status === "needs_human_review", "an edit must invalidate prior grounding");
  assert(edited.grounding_checked_at === null, "an edit must clear the prior grounding timestamp");
  assert(Array.isArray(edited.grounding_flags) && edited.grounding_flags.includes("user_edited_after_check"), "an edit must require revalidation");
  const checkedAfterEdit = await requireData(
    owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: grounded.id }),
    "edited object grounding revalidation",
  );
  assert(checkedAfterEdit.groundingStatus === "needs_human_review", "edited object must remain outside the queue until it is re-approved and valid");
  assert(checkedAfterEdit.groundingVersion === 2, "manual revalidation must increment the grounding version");

  const weak = await createLearningObject(owner, course.id, document.id, chunk.id, "根拠にない答え", "weak");
  const weakCheck = await requireData(
    owner.client.rpc("revalidate_learning_object_grounding", { p_learning_object_id: weak.id }),
    "weak object grounding revalidation",
  );
  assert(weakCheck.groundingStatus === "weak_evidence", "unsupported answer must be weak evidence");
  const blockedSession = await owner.client.rpc("create_study_session", {
    p_course_id: course.id,
    p_mode: "minutes_5",
    p_session_type: "new",
    p_planned_minutes: 5,
    p_timezone: "Asia/Tokyo",
    p_learning_object_ids: [weak.id],
  });
  assert(Boolean(blockedSession.error), "weak-evidence object must not enter a study session");
}

async function createTestUser(label) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const suffix = randomUUID();
  const email = `p6-grounding-${label}-${suffix}@example.test`;
  const password = `P6-${randomUUID()}-aA1!`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await client.auth.signUp({ email, password });
    if (!result.error && result.data.user && result.data.session) return { client, id: result.data.user.id };
    if (attempt < 4) await delay(750);
  }
  throw new Error("Local test user creation failed after retrying the local Auth service");
}

async function createOwnerDocument(owner, courseId) {
  const id = randomUUID();
  const path = `${owner.id}/${courseId}/${id}/source.pdf`;
  const upload = await owner.client.storage.from("source-pdfs").upload(
    path,
    new Blob(["%PDF-1.4\n% P6-02 verification\n"], { type: "application/pdf" }),
    { contentType: "application/pdf", upsert: false },
  );
  if (upload.error) throw new Error(`Private test PDF upload failed: ${upload.error.message}`);
  await requireData(
    owner.client.rpc("register_pdf_document", {
      p_document_id: id,
      p_course_id: courseId,
      p_filename: "p6-02-verification.pdf",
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

async function createLearningObject(owner, courseId, documentId, chunkId, answer, label) {
  const knowledge = await requireData(
    owner.client.from("knowledge_items")
      .insert({
        course_id: courseId,
        title: `P6-02 ${label}`,
        description: "Grounding verification item",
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
        hierarchy_path: ["P6-02 verification"],
        normalized_title: `p6-02-${label}`,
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
        answer,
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
        normalized_answer: answer,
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
