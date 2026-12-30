import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ watchlists: [] });
  }
  const sb = await createSupabaseServerClient();
  const { data: lists, error } = await sb
    .from("watchlists")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let watchlists = lists ?? [];
  if (watchlists.length === 0) {
    const { data: created } = await sb
      .from("watchlists")
      .insert({
        name: "핵심 관심종목",
        description: "매수 목표가와 밸류에이션을 추적하는 기본 워치리스트",
        view_preset: "tamin",
      })
      .select("*");
    watchlists = created ?? [];
  }

  const { data: items } = await sb
    .from("watchlist_items")
    .select("*")
    .order("added_at", { ascending: false });

  const itemList = items ?? [];
  const tickers = Array.from(
    new Set(itemList.map((i: { ticker: string }) => i.ticker.toUpperCase()))
  );

  const universeMap = new Map<string, Record<string, unknown>>();
  if (tickers.length > 0) {
    const { data: uRows } = await sb
      .from("screener_universe")
      .select(
        "ticker, name, sector, industry, price, market_cap_m, pe_ttm, forward_pe, ev_ebitda, ev_fcf, fcf_yield, roic, roic_5y_avg, operating_margin, gross_margin, revenue_cagr_3y, eps_cagr_3y, net_debt_to_ebitda, debt_to_equity, piotroski_f, return_1y_pct, dividend_yield"
      )
      .in("ticker", tickers);
    for (const r of uRows ?? []) {
      universeMap.set(String(r.ticker).toUpperCase(), r);
    }
  }

  const itemsByWl = new Map<string, Array<Record<string, unknown>>>();
  for (const it of itemList) {
    const tk = String(it.ticker).toUpperCase();
    const u = universeMap.get(tk) ?? {};
    const curPrice = u.price != null ? Number(u.price) : null;
    const targetBuy =
      it.target_buy_price != null ? Number(it.target_buy_price) : null;
    const targetSell =
      it.target_sell_price != null ? Number(it.target_sell_price) : null;
    const pctToBuy =
      curPrice && curPrice > 0 && targetBuy && targetBuy > 0
        ? Number((((targetBuy - curPrice) / curPrice) * 100).toFixed(1))
        : null;
    const pctToSell =
      curPrice && curPrice > 0 && targetSell && targetSell > 0
        ? Number((((targetSell - curPrice) / curPrice) * 100).toFixed(1))
        : null;

    const enriched = {
      ...it,
      ticker: tk,
      company_name: it.company_name || (u.name as string) || tk,
      metrics: u,
      current_price: curPrice,
      pct_to_buy: pctToBuy,
      pct_to_sell: pctToSell,
      in_buy_zone: curPrice != null && targetBuy != null && curPrice <= targetBuy,
    };
    const arr = itemsByWl.get(String(it.watchlist_id)) ?? [];
    arr.push(enriched);
    itemsByWl.set(String(it.watchlist_id), arr);
  }

  const result = watchlists.map((wl: Record<string, unknown>) => ({
    ...wl,
    items: itemsByWl.get(String(wl.id)) ?? [],
  }));

  return NextResponse.json({ watchlists: result });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    watchlist_id?: string;
    name?: string;
    description?: string;
    ticker?: string;
    company_name?: string;
    target_buy_price?: number | null;
    target_sell_price?: number | null;
    memo?: string;
    items?: Array<{
      ticker: string;
      company_name?: string;
      target_buy_price?: number | null;
    }>;
  };

  // Mode A: Add single ticker to existing watchlist
  if (body.watchlist_id && body.ticker) {
    const cleanTicker = body.ticker.trim().toUpperCase();
    const { data: uRow } = await sb
      .from("screener_universe")
      .select("name")
      .eq("ticker", cleanTicker)
      .maybeSingle();

    const { data, error } = await sb
      .from("watchlist_items")
      .upsert(
        {
          watchlist_id: body.watchlist_id,
          ticker: cleanTicker,
          company_name:
            body.company_name?.trim() || (uRow?.name as string) || cleanTicker,
          target_buy_price: body.target_buy_price ?? null,
          target_sell_price: body.target_sell_price ?? null,
          memo: (body.memo ?? "").trim(),
        },
        { onConflict: "watchlist_id,ticker" }
      )
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ item: data });
  }

  // Mode B: Create new watchlist (optionally bulk-seeded with items)
  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json(
      { error: "워치리스트 이름이 필요합니다." },
      { status: 400 }
    );
  }
  const { data: wl, error } = await sb
    .from("watchlists")
    .insert({
      name,
      description: (body.description ?? "").trim(),
      view_preset: "tamin",
    })
    .select("*")
    .single();
  if (error || !wl) {
    return NextResponse.json(
      { error: error?.message || "생성 실패" },
      { status: 500 }
    );
  }

  if (Array.isArray(body.items) && body.items.length > 0) {
    const rows = body.items
      .map((i) => ({
        watchlist_id: wl.id,
        ticker: i.ticker.trim().toUpperCase(),
        company_name: (i.company_name ?? i.ticker).trim(),
        target_buy_price: i.target_buy_price ?? null,
      }))
      .filter((r) => r.ticker);
    if (rows.length > 0) {
      await sb.from("watchlist_items").upsert(rows, {
        onConflict: "watchlist_id,ticker",
      });
    }
  }

  return NextResponse.json({ watchlist: wl });
}

export async function PATCH(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    itemId?: string;
    watchlistId?: string;
    target_buy_price?: number | null;
    target_sell_price?: number | null;
    memo?: string;
    name?: string;
    view_preset?: string;
  };

  if (body.itemId) {
    const patch: Record<string, unknown> = {};
    if ("target_buy_price" in body) patch.target_buy_price = body.target_buy_price;
    if ("target_sell_price" in body) patch.target_sell_price = body.target_sell_price;
    if (typeof body.memo === "string") patch.memo = body.memo;
    const { data, error } = await sb
      .from("watchlist_items")
      .update(patch)
      .eq("id", body.itemId)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ item: data });
  }

  if (body.watchlistId) {
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
    if (typeof body.view_preset === "string") patch.view_preset = body.view_preset;
    const { data, error } = await sb
      .from("watchlists")
      .update(patch)
      .eq("id", body.watchlistId)
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ watchlist: data });
  }

  return NextResponse.json({ error: "대상 ID가 없습니다." }, { status: 400 });
}

export async function DELETE(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const itemId = searchParams.get("itemId");
  const id = searchParams.get("id");
  const sb = await createSupabaseServerClient();

  if (itemId) {
    const { error } = await sb
      .from("watchlist_items")
      .delete()
      .eq("id", itemId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  if (id) {
    const { error } = await sb.from("watchlists").delete().eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "id 또는 itemId 필요" }, { status: 400 });
}
