import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { SUPERINVESTOR_SEEDS } from "@/lib/sec-13f";

export async function GET(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      gurus: SUPERINVESTOR_SEEDS,
      consensus: [],
      tickerHolders: [],
    });
  }

  const { searchParams } = new URL(req.url);
  const tickerFilter = searchParams.get("ticker")?.trim().toUpperCase();

  const sb = await createSupabaseServerClient();

  // Ensure seeds exist in gurus table
  const { data: existingGurus, error: gErr } = await sb
    .from("gurus")
    .select("*")
    .order("aum_usd", { ascending: false, nullsFirst: false });

  if (gErr) {
    return NextResponse.json({ error: gErr.message }, { status: 500 });
  }

  let gurus = existingGurus ?? [];
  if (gurus.length === 0) {
    const { data: seeded } = await sb
      .from("gurus")
      .upsert(
        SUPERINVESTOR_SEEDS.map((s) => ({
          slug: s.slug,
          name: s.name,
          firm_name: s.firm_name,
          cik: s.cik,
          style_tag: s.style_tag,
          bio: s.bio,
        })),
        { onConflict: "cik" }
      )
      .select("*");
    gurus = seeded ?? [];
  }

  const guruById = new Map<string, Record<string, unknown>>();
  for (const g of gurus) {
    guruById.set(String(g.id), g);
  }

  // If filtering by specific ticker (e.g. Stock Detail Ownership -> Superinvestors strip)
  if (tickerFilter) {
    const { data: hRows } = await sb
      .from("guru_holdings")
      .select("*")
      .eq("ticker", tickerFilter)
      .order("portfolio_weight_pct", { ascending: false });

    const tickerHolders = (hRows ?? [])
      .map((h: Record<string, unknown>) => {
        const g = guruById.get(String(h.guru_id));
        if (!g) return null;
        // Only latest filing for each guru
        if (g.latest_period_end && h.period_end !== g.latest_period_end) {
          return null;
        }
        return {
          guru_slug: g.slug,
          guru_name: g.name,
          firm_name: g.firm_name,
          style_tag: g.style_tag,
          period_end: h.period_end,
          filed_at: h.filed_at,
          shares: Number(h.shares ?? 0),
          value_usd: Number(h.value_usd ?? 0),
          portfolio_weight_pct: Number(h.portfolio_weight_pct ?? 0),
          shares_change_pct:
            h.shares_change_pct != null ? Number(h.shares_change_pct) : null,
          action_type: String(h.action_type ?? "HOLD"),
          est_avg_price:
            h.est_avg_price != null ? Number(h.est_avg_price) : null,
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      ticker: tickerFilter,
      tickerHolders,
    });
  }

  // Fetch active holdings across gurus to build Consensus Picks & per-guru Top 3 preview
  const { data: allHoldings } = await sb
    .from("guru_holdings")
    .select(
      "guru_id, period_end, ticker, issuer_name, value_usd, portfolio_weight_pct, action_type, shares_change_pct"
    )
    .neq("action_type", "SOLD")
    .order("portfolio_weight_pct", { ascending: false })
    .limit(2000);

  const topByGuru = new Map<
    string,
    Array<{ ticker: string | null; issuer_name: string; weight: number; action: string }>
  >();

  const consensusMap = new Map<
    string,
    {
      ticker: string;
      issuer_name: string;
      holders: Array<{
        slug: string;
        name: string;
        weight: number;
        action: string;
      }>;
      buyAddCount: number;
      newCount: number;
      totalValueUsd: number;
    }
  >();

  for (const h of allHoldings ?? []) {
    const g = guruById.get(String(h.guru_id));
    if (!g) continue;
    if (g.latest_period_end && h.period_end !== g.latest_period_end) continue;

    const gid = String(h.guru_id);
    const list = topByGuru.get(gid) ?? [];
    if (list.length < 5) {
      list.push({
        ticker: h.ticker ? String(h.ticker) : null,
        issuer_name: String(h.issuer_name),
        weight: Number(h.portfolio_weight_pct ?? 0),
        action: String(h.action_type ?? "HOLD"),
      });
      topByGuru.set(gid, list);
    }

    if (h.ticker) {
      const tk = String(h.ticker).toUpperCase();
      let c = consensusMap.get(tk);
      if (!c) {
        c = {
          ticker: tk,
          issuer_name: String(h.issuer_name),
          holders: [],
          buyAddCount: 0,
          newCount: 0,
          totalValueUsd: 0,
        };
        consensusMap.set(tk, c);
      }
      const action = String(h.action_type ?? "HOLD");
      c.holders.push({
        slug: String(g.slug),
        name: String(g.name),
        weight: Number(h.portfolio_weight_pct ?? 0),
        action,
      });
      if (action === "NEW" || action === "ADD") c.buyAddCount += 1;
      if (action === "NEW") c.newCount += 1;
      c.totalValueUsd += Number(h.value_usd ?? 0);
    }
  }

  const enrichedGurus = gurus.map((g: Record<string, unknown>) => ({
    ...g,
    top_holdings: topByGuru.get(String(g.id)) ?? [],
  }));

  const consensus = Array.from(consensusMap.values())
    .filter((c) => c.holders.length >= 2)
    .sort(
      (a, b) =>
        b.buyAddCount - a.buyAddCount ||
        b.holders.length - a.holders.length ||
        b.totalValueUsd - a.totalValueUsd
    )
    .slice(0, 40);

  return NextResponse.json({
    gurus: enrichedGurus,
    consensus,
  });
}
