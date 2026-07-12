import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const querySchema = z.object({ objectId: z.uuid() });
const sourceSchema = z.object({
  source_page_start: z.number().int().positive(),
  source_document: z.object({ storage_path: z.string() }),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({ objectId: request.nextUrl.searchParams.get("objectId") });
  if (!parsed.success) return NextResponse.json({ error: "objectIdが不正です" }, { status: 400 });
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { data, error } = await supabase
      .from("learning_objects")
      .select("source_page_start, source_document:documents!learning_objects_source_document_id_fkey(storage_path)")
      .eq("id", parsed.data.objectId)
      .maybeSingle();
    if (error) throw new Error(`PDF根拠を取得できませんでした: ${error.message}`);
    if (!data) return NextResponse.json({ error: "問題が見つかりません" }, { status: 404 });
    const source = sourceSchema.safeParse(data as unknown);
    if (!source.success) throw new Error("PDF根拠データの形式が不正です");
    const { data: signed, error: signedError } = await supabase.storage
      .from("source-pdfs")
      .createSignedUrl(source.data.source_document.storage_path, 300);
    if (signedError) throw new Error(`PDFを開くURLを発行できませんでした: ${signedError.message}`);
    return NextResponse.json({
      url: `${signed.signedUrl}#page=${source.data.source_page_start}`,
      expiresInSeconds: 300,
    });
  } catch (error: unknown) {
    console.error("Learning Object source URL failed", {
      objectId: parsed.data.objectId,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return NextResponse.json({ error: error instanceof Error ? error.message : "PDF根拠を開けませんでした" }, { status: 500 });
  }
}
