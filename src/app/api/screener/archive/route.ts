import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ items: [] });
  }
  const sb = await createSupabaseServerClient();
  const { data: items, error } = await sb
    .from("screener_archive")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const list = items ?? [];
  if (list.length === 0) {
    return NextResponse.json({ items: [] });
  }

  // Enrich with latest price & market cap from screener_universe for return-since-save calculation
  const tickers = list.map((x: { ticker: string }) => x.ticker);
  const { data: liveRows } = await sb
    .from("screener_universe")
    .select("ticker, price, market_cap_m")
    .in("ticker", tickers);

  const liveMap = new Map<
    string,
    { price: number | null; market_cap_m: number | null }
  >();
  for (const r of liveRows ?? []) {
    liveMap.set(r.ticker, {
      price: r.price != null ? Number(r.price) : null,
      market_cap_m: r.market_cap_m != null ? Number(r.market_cap_m) : null,
    });
  }

  const enriched = list.map((item: Record<string, unknown>) => {
    const live = liveMap.get(String(item.ticker));
    const savedPrice =
      item.saved_price != null ? Number(item.saved_price) : null;
    const currentPrice = live?.price ?? savedPrice;
    const changeSinceSavePct =
      savedPrice && savedPrice > 0 && currentPrice != null
        ? Number((((currentPrice - savedPrice) / savedPrice) * 100).toFixed(2))
        : null;
    return {
      ...item,
      current_price: currentPrice,
      change_since_save_pct: changeSinceSavePct,
    };
  });

  return NextResponse.json({ items: enriched });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    ticker?: string;
    name?: string;
    exchange?: string | null;
    sector?: string | null;
    source_screen?: string;
    saved_price?: number | null;
    saved_market_cap_m?: number | null;
    snapshot_json?: Record<string, unknown>;
    memo?: string;
  };

  const ticker = (body.ticker ?? "").trim().toUpperCase();
  if (!ticker) {
    return NextResponse.json({ error: "ticker가 필요합니다." }, { status: 400 });
  }

  const { data, error } = await sb
    .from("screener_archive")
    .upsert(
      {
        ticker,
        name: (body.name ?? ticker).trim(),
        exchange: body.exchange ?? null,
        sector: body.sector ?? null,
        source_screen: body.source_screen ?? "",
        saved_price: body.saved_price ?? null,
        saved_market_cap_m: body.saved_market_cap_m ?? null,
        snapshot_json: body.snapshot_json ?? {},
        memo: body.memo ?? "",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "ticker" }
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
}

export async function PATCH(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as { ticker?: string; memo?: string };
  const ticker = (body.ticker ?? "").trim().toUpperCase();
  if (!ticker) {
    return NextResponse.json({ error: "ticker가 필요합니다." }, { status: 400 });
  }
  const { data, error } = await sb
    .from("screener_archive")
    .update({
      memo: body.memo ?? "",
      updated_at: new Date().toISOString(),
    })
    .eq("ticker", ticker)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
}

export async function DELETE(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const ticker = (searchParams.get("ticker") ?? "").trim().toUpperCase();
  if (!ticker) {
    return NextResponse.json({ error: "ticker가 필요합니다." }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const { error } = await sb
    .from("screener_archive")
    .delete()
    .eq("ticker", ticker);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
