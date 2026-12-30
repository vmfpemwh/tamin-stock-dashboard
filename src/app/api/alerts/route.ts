import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ alerts: [], logs: [] });
  }
  const { searchParams } = new URL(req.url);
  const ticker = searchParams.get("ticker")?.trim().toUpperCase();
  const logsOnly = searchParams.get("logs") === "1";

  const sb = await createSupabaseServerClient();

  const { data: logs } = await sb
    .from("alert_logs")
    .select("*")
    .order("triggered_at", { ascending: false })
    .limit(30);

  if (logsOnly) {
    return NextResponse.json({ logs: logs ?? [] });
  }

  let q = sb
    .from("price_alerts")
    .select("*")
    .order("created_at", { ascending: false });
  if (ticker) q = q.eq("ticker", ticker);
  const { data: alerts, error } = await q;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const list = alerts ?? [];
  const tickers = Array.from(
    new Set(list.map((a: { ticker: string }) => a.ticker.toUpperCase()))
  );
  const uMap = new Map<string, Record<string, unknown>>();
  if (tickers.length > 0) {
    const { data: uRows } = await sb
      .from("screener_universe")
      .select("ticker, price, forward_pe, fcf_yield")
      .in("ticker", tickers);
    for (const r of uRows ?? []) {
      uMap.set(String(r.ticker).toUpperCase(), r);
    }
  }

  const enriched = list.map((a: Record<string, unknown>) => {
    const u = uMap.get(String(a.ticker).toUpperCase()) ?? {};
    return {
      ...a,
      live_price: u.price != null ? Number(u.price) : null,
      live_forward_pe: u.forward_pe != null ? Number(u.forward_pe) : null,
      live_fcf_yield: u.fcf_yield != null ? Number(u.fcf_yield) : null,
    };
  });

  return NextResponse.json({ alerts: enriched, logs: logs ?? [] });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const body = (await req.json()) as {
    ticker: string;
    company_name?: string;
    metric_type:
      | "price"
      | "fwd_pe"
      | "fcf_yield"
      | "low_52w_pct"
      | "sec_filing"
      | "insider_buy";
    operator?: "<=" | ">=" | "event";
    threshold_value?: number | null;
    note?: string;
  };

  const ticker = (body.ticker ?? "").trim().toUpperCase();
  if (!ticker) {
    return NextResponse.json({ error: "티커가 필요합니다." }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const { data: uRow } = await sb
    .from("screener_universe")
    .select("name")
    .eq("ticker", ticker)
    .maybeSingle();

  const { data, error } = await sb
    .from("price_alerts")
    .insert({
      ticker,
      company_name: body.company_name?.trim() || (uRow?.name as string) || ticker,
      metric_type: body.metric_type ?? "price",
      operator:
        body.metric_type === "sec_filing" || body.metric_type === "insider_buy"
          ? "event"
          : body.operator ?? "<=",
      threshold_value: body.threshold_value ?? null,
      note: (body.note ?? "").trim(),
      is_active: true,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ alert: data });
}

export async function PATCH(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const body = (await req.json()) as {
    id?: string;
    is_active?: boolean;
    threshold_value?: number | null;
    is_triggered?: boolean;
    markAllRead?: boolean;
  };
  const sb = await createSupabaseServerClient();

  if (body.markAllRead) {
    await sb.from("alert_logs").update({ is_read: true }).eq("is_read", false);
    return NextResponse.json({ ok: true });
  }

  if (!body.id) {
    return NextResponse.json({ error: "id 필요" }, { status: 400 });
  }
  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof body.is_active === "boolean") patch.is_active = body.is_active;
  if (typeof body.is_triggered === "boolean") patch.is_triggered = body.is_triggered;
  if ("threshold_value" in body) patch.threshold_value = body.threshold_value;

  const { data, error } = await sb
    .from("price_alerts")
    .update(patch)
    .eq("id", body.id)
    .select("*")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ alert: data });
}

export async function DELETE(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id 필요" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const { error } = await sb.from("price_alerts").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
