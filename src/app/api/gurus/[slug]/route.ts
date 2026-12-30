import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const { data: guru, error } = await sb
    .from("gurus")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !guru) {
    return NextResponse.json(
      { error: "해당 구루 정보를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const { data: holdings } = await sb
    .from("guru_holdings")
    .select("*")
    .eq("guru_id", guru.id)
    .order("portfolio_weight_pct", { ascending: false });

  // Only show latest period rows
  const filtered = (holdings ?? []).filter(
    (h: { period_end: string }) =>
      !guru.latest_period_end || h.period_end === guru.latest_period_end
  );

  // Enrich live prices from screener_universe for tickers
  const tickers = Array.from(
    new Set(
      filtered
        .map((h: { ticker?: string | null }) => h.ticker)
        .filter((t): t is string => Boolean(t))
    )
  );
  const priceMap = new Map<string, number>();
  if (tickers.length > 0) {
    const { data: uRows } = await sb
      .from("screener_universe")
      .select("ticker, price")
      .in("ticker", tickers);
    for (const r of uRows ?? []) {
      if (r.price != null) priceMap.set(r.ticker, Number(r.price));
    }
  }

  const enrichedHoldings = filtered.map((h: Record<string, unknown>) => ({
    ...h,
    current_price: h.ticker ? priceMap.get(String(h.ticker)) ?? null : null,
  }));

  return NextResponse.json({
    guru,
    holdings: enrichedHoldings,
  });
}
