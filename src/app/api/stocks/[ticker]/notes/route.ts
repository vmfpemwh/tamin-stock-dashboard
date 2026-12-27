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
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ notes: [] });
  }
  const sb = await createSupabaseServerClient();
  const { data: st } = await sb
    .from("stocks")
    .select("id")
    .eq("ticker", ticker.toUpperCase())
    .maybeSingle();
  if (!st?.id) return NextResponse.json({ notes: [] });

  const { data: notes } = await sb
    .from("stock_notes")
    .select("*")
    .eq("stock_id", st.id)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  return NextResponse.json({ notes: notes ?? [] });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const body = await request.json();
  const title = String(body.title || "새 리서치 노트").trim();
  const content_md = String(body.content_md || "");

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const { data: st } = await sb
    .from("stocks")
    .select("id")
    .eq("ticker", ticker.toUpperCase())
    .maybeSingle();

  if (!st?.id) {
    return NextResponse.json({ error: "Stock not found" }, { status: 404 });
  }

  const { count } = await sb
    .from("stock_notes")
    .select("id", { count: "exact", head: true })
    .eq("stock_id", st.id);

  const { data: note, error } = await sb
    .from("stock_notes")
    .insert({
      stock_id: st.id,
      title,
      content_md,
      sort_order: count ?? 0,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ note }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const { id, title, content_md } = body;
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const sb = await createSupabaseServerClient();
  const patch: Record<string, unknown> = {};
  if (title !== undefined) patch.title = String(title);
  if (content_md !== undefined) patch.content_md = String(content_md);

  const { data: note, error } = await sb
    .from("stock_notes")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ note });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const sb = await createSupabaseServerClient();
  const { error } = await sb.from("stock_notes").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
