import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { syncSubstackPublicProfile } from "@/lib/substack-sync";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ sources: [], handle: "fredjou" });
  }
  const sb = await createSupabaseServerClient();
  const [{ data: sources }, { data: settings }] = await Promise.all([
    sb
      .from("substack_sources")
      .select("id, name, base_url, subdomain, category, is_active, auto_discovered")
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    sb.from("user_settings").select("substack_handle").limit(1).maybeSingle(),
  ]);

  return NextResponse.json({
    sources: sources ?? [],
    handle: settings?.substack_handle || "fredjou",
  });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    action?: string;
    handle?: string;
    name?: string;
    base_url?: string;
  };

  if (body.action === "sync_profile") {
    const { data: settings } = await sb
      .from("user_settings")
      .select("id, substack_handle")
      .limit(1)
      .maybeSingle();

    const handle = (body.handle || settings?.substack_handle || "fredjou")
      .replace(/^@/, "")
      .trim();

    if (settings?.id && body.handle) {
      await sb
        .from("user_settings")
        .update({ substack_handle: handle })
        .eq("id", settings.id);
    }

    const syncRes = await syncSubstackPublicProfile(sb, handle, true);
    const { data: sources } = await sb
      .from("substack_sources")
      .select("id, name, base_url, subdomain, category, is_active, auto_discovered")
      .order("is_active", { ascending: false })
      .order("name", { ascending: true });

    return NextResponse.json({
      sync: syncRes,
      sources: sources ?? [],
      handle,
    });
  }

  // Manual add publication URL
  const rawUrl = (body.base_url ?? "").trim().replace(/\/+$/, "");
  if (!rawUrl) {
    return NextResponse.json(
      { error: "Substack 주소(URL)를 입력해 주세요." },
      { status: 400 }
    );
  }
  const baseUrl =
    rawUrl.startsWith("http://") || rawUrl.startsWith("https://")
      ? rawUrl
      : `https://${rawUrl}`;
  const host = baseUrl.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  const sub = host.endsWith(".substack.com")
    ? host.replace(".substack.com", "")
    : null;
  const name = (body.name ?? "").trim() || sub || host;

  const { data, error } = await sb
    .from("substack_sources")
    .upsert(
      {
        name,
        base_url: baseUrl,
        subdomain: sub,
        category: "investing",
        is_active: true,
        auto_discovered: false,
      },
      { onConflict: "base_url" }
    )
    .select("id, name, base_url, subdomain, category, is_active, auto_discovered")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ source: data });
}

export async function PATCH(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as { id?: string; is_active?: boolean };
  if (!body.id || typeof body.is_active !== "boolean") {
    return NextResponse.json({ error: "id와 is_active가 필요합니다." }, { status: 400 });
  }
  const { data, error } = await sb
    .from("substack_sources")
    .update({ is_active: body.is_active })
    .eq("id", body.id)
    .select("id, name, base_url, subdomain, category, is_active, auto_discovered")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ source: data });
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
  const { error } = await sb.from("substack_sources").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
