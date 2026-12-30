import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ layout: null });
  }
  const sb = await createSupabaseServerClient();
  const { data } = await sb
    .from("user_dashboard_layouts")
    .select("*")
    .eq("key", "default")
    .maybeSingle();
  return NextResponse.json({ layout: data ?? null });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ ok: true });
  }
  const body = (await req.json()) as {
    widgets_json?: unknown[];
    privacy_mode?: boolean;
    owner_mode?: boolean;
  };
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb
    .from("user_dashboard_layouts")
    .upsert(
      {
        key: "default",
        widgets_json: body.widgets_json ?? [],
        privacy_mode: Boolean(body.privacy_mode),
        owner_mode: Boolean(body.owner_mode),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    )
    .select("*")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ layout: data });
}
