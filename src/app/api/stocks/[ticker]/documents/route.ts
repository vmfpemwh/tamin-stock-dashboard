import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET(
  _req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  if (!isSupabaseServerConfigured()) return NextResponse.json({ documents: [] });

  const sb = await createSupabaseServerClient();
  const { data: st } = await sb
    .from("stocks")
    .select("id")
    .eq("ticker", ticker.toUpperCase())
    .maybeSingle();
  if (!st?.id) return NextResponse.json({ documents: [] });

  const { data: docs } = await sb
    .from("stock_documents")
    .select("*")
    .eq("stock_id", st.id)
    .order("created_at", { ascending: false });

  const enriched = await Promise.all(
    (docs ?? []).map(async (d) => {
      const { data: signed } = await sb.storage
        .from("stock-filings")
        .createSignedUrl(d.storage_path, 3600);
      return { ...d, download_url: signed?.signedUrl ?? null };
    })
  );

  return NextResponse.json({ documents: enriched });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 400 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const title = String(formData.get("title") || "").trim();
    const docType = String(formData.get("doc_type") || "10-K");
    const period = String(formData.get("period") || "").trim();

    if (!file) {
      return NextResponse.json({ error: "파일을 선택해 주세요." }, { status: 400 });
    }

    const sb = await createSupabaseServerClient();
    const { data: st } = await sb
      .from("stocks")
      .select("id")
      .eq("ticker", upper)
      .maybeSingle();

    if (!st?.id) {
      return NextResponse.json({ error: "종목을 찾을 수 없습니다." }, { status: 404 });
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const storagePath = `${upper}/${Date.now()}-${safeName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const { error: upErr } = await sb.storage
      .from("stock-filings")
      .upload(storagePath, bytes, {
        contentType: file.type || "application/octet-stream",
        upsert: false,
      });

    if (upErr) {
      return NextResponse.json({ error: `업로드 실패: ${upErr.message}` }, { status: 500 });
    }

    const { data: inserted, error: dbErr } = await sb
      .from("stock_documents")
      .insert({
        stock_id: st.id,
        title: title || file.name,
        doc_type: docType,
        period,
        file_name: file.name,
        storage_path: storagePath,
        file_size: file.size,
        mime_type: file.type || "application/octet-stream",
      })
      .select("*")
      .single();

    if (dbErr) {
      return NextResponse.json({ error: dbErr.message }, { status: 500 });
    }

    const { data: signed } = await sb.storage
      .from("stock-filings")
      .createSignedUrl(storagePath, 3600);

    return NextResponse.json(
      { document: { ...inserted, download_url: signed?.signedUrl ?? null } },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "파일 업로드 오류" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const sb = await createSupabaseServerClient();
  const { data: doc } = await sb
    .from("stock_documents")
    .select("storage_path")
    .eq("id", id)
    .maybeSingle();

  if (doc?.storage_path) {
    await sb.storage.from("stock-filings").remove([doc.storage_path]);
  }
  await sb.from("stock_documents").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
