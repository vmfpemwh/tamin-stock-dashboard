import { NextResponse } from "next/server";

export const maxDuration = 60;
import { createClient } from "@supabase/supabase-js";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  isSnapTradeConfigured,
  syncSnapTradeToSupabase,
} from "@/lib/snaptrade";

export async function POST(req: Request) {
  if (!isSnapTradeConfigured()) {
    return NextResponse.json(
      { error: "SnapTrade API 키(SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY)가 설정되지 않았습니다." },
      { status: 400 }
    );
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase 연결이 필요합니다." },
      { status: 400 }
    );
  }

  try {
    // Allow either authenticated browser session OR CRON_SECRET bearer token for daily automated sync
    const authHeader = req.headers.get("authorization") || "";
    const cronSecret = process.env.CRON_SECRET?.trim();
    const isCronAuth =
      Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

    let sb;
    if (isCronAuth && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      sb = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );
    } else {
      sb = await createSupabaseServerClient();
      const {
        data: { user },
      } = await sb.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: "인증이 필요합니다." }, { status: 401 });
      }
    }

    const summary = await syncSnapTradeToSupabase(sb);
    return NextResponse.json({ ok: true, summary });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "SnapTrade 동기화 중 오류 발생",
      },
      { status: 500 }
    );
  }
}
