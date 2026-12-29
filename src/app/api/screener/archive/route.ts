import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export interface ArchivedSetStock {
  ticker: string;
  name: string;
  exchange?: string | null;
  sector?: string | null;
  saved_price: number | null;
  market_cap_m: number | null;
  pe_ttm?: number | null;
  forward_pe?: number | null;
  fcf_yield?: number | null;
  roic?: number | null;
  roic_5y_avg?: number | null;
  operating_margin?: number | null;
  operating_margin_5y_avg?: number | null;
  gross_margin?: number | null;
  revenue_cagr_3y?: number | null;
  eps_cagr_3y?: number | null;
  net_debt_to_ebitda?: number | null;
  ev_ebitda?: number | null;
  piotroski_f?: number | null;
  // Dynamically enriched on GET:
  current_price?: number | null;
  change_since_save_pct?: number | null;
}

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ sets: [] });
  }
  const sb = await createSupabaseServerClient();
  const { data: sets, error } = await sb
    .from("screener_archive_sets")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const list = sets ?? [];
  if (list.length === 0) {
    return NextResponse.json({ sets: [] });
  }

  // Collect all unique tickers across all sets to fetch latest live prices in 1 query
  const allTickers = Array.from(
    new Set(
      list.flatMap((s: { stocks_json?: ArchivedSetStock[] }) =>
        Array.isArray(s.stocks_json) ? s.stocks_json.map((x) => x.ticker) : []
      )
    )
  ).filter(Boolean);

  const livePriceMap = new Map<string, number>();
  if (allTickers.length > 0) {
    const { data: liveRows } = await sb
      .from("screener_universe")
      .select("ticker, price")
      .in("ticker", allTickers);
    for (const r of liveRows ?? []) {
      if (r.price != null && Number.isFinite(Number(r.price))) {
        livePriceMap.set(r.ticker, Number(r.price));
      }
    }
  }

  const enrichedSets = list.map((s: Record<string, unknown>) => {
    const rawStocks = Array.isArray(s.stocks_json)
      ? (s.stocks_json as ArchivedSetStock[])
      : [];
    const returns: number[] = [];
    const enrichedStocks = rawStocks.map((st) => {
      const savedP = st.saved_price != null ? Number(st.saved_price) : null;
      const curP = livePriceMap.get(st.ticker) ?? savedP;
      const chg =
        savedP && savedP > 0 && curP != null
          ? Number((((curP - savedP) / savedP) * 100).toFixed(2))
          : null;
      if (chg != null) returns.push(chg);
      return {
        ...st,
        current_price: curP,
        change_since_save_pct: chg,
      };
    });
    const avgReturn =
      returns.length > 0
        ? Number(
            (returns.reduce((a, b) => a + b, 0) / returns.length).toFixed(2)
          )
        : null;
    return {
      ...s,
      stock_count: enrichedStocks.length,
      stocks_json: enrichedStocks,
      avg_return_pct: avgReturn,
    };
  });

  return NextResponse.json({ sets: enrichedSets });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    title?: string;
    screen_name?: string;
    filters_json?: Record<string, unknown>;
    stocks_json?: ArchivedSetStock[];
    memo?: string;
  };

  const stocks = Array.isArray(body.stocks_json) ? body.stocks_json : [];
  if (stocks.length === 0) {
    return NextResponse.json(
      { error: "저장할 종목이 최소 1개 이상 필요합니다." },
      { status: 400 }
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const screenName = (body.screen_name ?? "직접 조건").trim() || "직접 조건";
  const title = (body.title ?? "").trim() || `${screenName} (${today})`;

  const { data, error } = await sb
    .from("screener_archive_sets")
    .insert({
      title,
      screen_name: screenName,
      filters_json: body.filters_json ?? {},
      stock_count: stocks.length,
      stocks_json: stocks,
      memo: (body.memo ?? "").trim(),
      updated_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ set: data });
}

export async function PATCH(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    id?: string;
    title?: string;
    memo?: string;
    removeTicker?: string;
  };
  if (!body.id) {
    return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });
  }

  if (body.removeTicker) {
    const { data: existing } = await sb
      .from("screener_archive_sets")
      .select("stocks_json")
      .eq("id", body.id)
      .single();
    const current = Array.isArray(existing?.stocks_json)
      ? (existing.stocks_json as ArchivedSetStock[])
      : [];
    const next = current.filter(
      (s) => s.ticker.toUpperCase() !== body.removeTicker!.toUpperCase()
    );
    const { data, error } = await sb
      .from("screener_archive_sets")
      .update({
        stocks_json: next,
        stock_count: next.length,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.id)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ set: data });
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof body.memo === "string") patch.memo = body.memo;
  if (typeof body.title === "string" && body.title.trim()) {
    patch.title = body.title.trim();
  }

  const { data, error } = await sb
    .from("screener_archive_sets")
    .update(patch)
    .eq("id", body.id)
    .select("*")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ set: data });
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
  const { error } = await sb
    .from("screener_archive_sets")
    .delete()
    .eq("id", id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
