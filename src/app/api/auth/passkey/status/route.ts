import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      authenticated: false,
      count: 0,
      passkeys: [],
      email: null,
    });
  }
  const sb = await createSupabaseServerClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { authenticated: false, count: 0, passkeys: [], email: null },
      { status: 401 }
    );
  }

  const { data: rows } = await sb
    .from("user_passkeys")
    .select("id, device_name, created_at, last_used_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const passkeys = rows ?? [];
  return NextResponse.json({
    authenticated: true,
    count: passkeys.length,
    passkeys,
    email: user.email ?? null,
  });
}
