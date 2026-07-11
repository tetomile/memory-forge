import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { isSameOriginRequest } from "@/lib/http/security";
import { deletePdfDocumentWithSupabase } from "@/lib/supabase/pdf-processing-server";
import { createClient } from "@/lib/supabase/server";

const requestSchema = z.object({ documentId: z.uuid() });

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "許可されていない送信元です" }, { status: 403 });
  }
  if (!getPublicEnv()) {
    return NextResponse.json({ error: "Supabaseが未設定です" }, { status: 503 });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "documentIdが不正です" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
  }

  try {
    await deletePdfDocumentWithSupabase(supabase, parsed.data.documentId);
    return NextResponse.json({ deleted: true });
  } catch (deleteError: unknown) {
    console.error("PDF deletion failed", {
      documentId: parsed.data.documentId,
      errorName: deleteError instanceof Error ? deleteError.name : "UnknownError",
    });
    return NextResponse.json(
      { error: deleteError instanceof Error ? deleteError.message : "PDFを削除できませんでした" },
      { status: 422 },
    );
  }
}
