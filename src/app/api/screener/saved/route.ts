import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ screens: [] });
  }
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("saved_screens")
    .select("id, name, config_json, updated_at")
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ screens: data ?? [] });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const body = (await req.json()) as {
    id?: string;
    name?: string;
    config_json?: Record<string, unknown>;
  };
  const name = (body.name ?? "").trim();
  if (!name || !body.config_json) {
    return NextResponse.json(
      { error: "스크리너 이름과 설정이 필요합니다." },
      { status: 400 }
    );
  }

  const sb = await createSupabaseServerClient();
  if (body.id) {
    const { data, error } = await sb
      .from("saved_screens")
      .update({
        name,
        config_json: body.config_json,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.id)
      .select("id, name, config_json, updated_at")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ screen: data });
  }

  const { data, error } = await sb
    .from("saved_screens")
    .upsert(
      {
        name,
        config_json: body.config_json,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "name" }
    )
    .select("id, name, config_json, updated_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ screen: data });
}

export async function DELETE(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const { error } = await sb.from("saved_screens").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
