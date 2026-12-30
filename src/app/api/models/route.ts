import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ models: [] });
  }
  const { searchParams } = new URL(req.url);
  const ticker = searchParams.get("ticker")?.trim().toUpperCase();

  const sb = await createSupabaseServerClient();
  let query = sb
    .from("valuation_models")
    .select("*")
    .order("updated_at", { ascending: false });
  if (ticker) {
    query = query.eq("ticker", ticker);
  }
  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const list = rows ?? [];
  const tickers = Array.from(
    new Set(list.map((r: { ticker: string }) => r.ticker))
  ).filter(Boolean);

  const livePriceMap = new Map<string, number>();
  if (tickers.length > 0) {
    const { data: uRows } = await sb
      .from("screener_universe")
      .select("ticker, price")
      .in("ticker", tickers);
    for (const r of uRows ?? []) {
      if (r.price != null && Number.isFinite(Number(r.price))) {
        livePriceMap.set(r.ticker, Number(r.price));
      }
    }
  }

  const enriched = list.map((m: Record<string, unknown>) => {
    const t = String(m.ticker ?? "");
    const curPrice =
      livePriceMap.get(t) ??
      (m.saved_price != null ? Number(m.saved_price) : null);
    const fvBase =
      m.fair_value_base != null ? Number(m.fair_value_base) : null;
    const liveMos =
      curPrice != null && fvBase != null && fvBase > 0
        ? Number((((fvBase - curPrice) / fvBase) * 100).toFixed(1))
        : (m.margin_of_safety_pct as number | null);
    const liveUpside =
      curPrice != null && curPrice > 0 && fvBase != null
        ? Number((((fvBase - curPrice) / curPrice) * 100).toFixed(1))
        : null;
    return {
      ...m,
      current_price: curPrice,
      live_margin_of_safety_pct: liveMos,
      live_upside_pct: liveUpside,
    };
  });

  return NextResponse.json({ models: enriched });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const body = (await req.json()) as {
    id?: string;
    ticker: string;
    company_name?: string;
    title?: string;
    model_mode: "guided" | "dcf" | "badolato";
    saved_price?: number | null;
    fair_value_bear?: number | null;
    fair_value_base?: number | null;
    fair_value_bull?: number | null;
    implied_irr_pct?: number | null;
    margin_of_safety_pct?: number | null;
    reverse_dcf_growth_pct?: number | null;
    discount_rate_pct?: number | null;
    assumptions_json?: Record<string, unknown>;
    notes?: string;
  };

  const ticker = (body.ticker ?? "").trim().toUpperCase();
  if (!ticker) {
    return NextResponse.json({ error: "ticker가 필요합니다." }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const payload = {
    ticker,
    company_name: (body.company_name ?? ticker).trim(),
    title: (body.title ?? "기본 밸류에이션 모델").trim(),
    model_mode: body.model_mode ?? "guided",
    saved_price: body.saved_price ?? null,
    fair_value_bear: body.fair_value_bear ?? null,
    fair_value_base: body.fair_value_base ?? null,
    fair_value_bull: body.fair_value_bull ?? null,
    implied_irr_pct: body.implied_irr_pct ?? null,
    margin_of_safety_pct: body.margin_of_safety_pct ?? null,
    reverse_dcf_growth_pct: body.reverse_dcf_growth_pct ?? null,
    discount_rate_pct: body.discount_rate_pct ?? 12,
    assumptions_json: body.assumptions_json ?? {},
    notes: (body.notes ?? "").trim(),
    updated_at: new Date().toISOString(),
  };

  if (body.id) {
    const { data, error } = await sb
      .from("valuation_models")
      .update(payload)
      .eq("id", body.id)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ model: data });
  }

  const { data, error } = await sb
    .from("valuation_models")
    .insert(payload)
    .select("*")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ model: data });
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
  const { error } = await sb.from("valuation_models").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
