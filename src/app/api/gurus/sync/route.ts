import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  buildNameToTickerMap,
  fetchLatestTwo13FFilings,
  resolveCusipsToTickers,
  SUPERINVESTOR_SEEDS,
} from "@/lib/sec-13f";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    slug?: string;
    batchSize?: number;
  };

  const sb = await createSupabaseServerClient();

  // Upsert seeds first (conflict on slug so CIK updates like Pershing Square Inc. apply cleanly)
  const validSlugs = SUPERINVESTOR_SEEDS.map((s) => s.slug);
  await sb.from("gurus").upsert(
    SUPERINVESTOR_SEEDS.map((s) => ({
      slug: s.slug,
      name: s.name,
      firm_name: s.firm_name,
      cik: s.cik,
      style_tag: s.style_tag,
      bio: s.bio,
    })),
    { onConflict: "slug" }
  );
  // Remove retired seed slugs (e.g., guy-spier who stopped 13F in 2020)
  await sb.from("gurus").delete().not("slug", "in", `(${validSlugs.map((s) => `"${s}"`).join(",")})`);

  let targetQuery = sb.from("gurus").select("*");
  if (body.slug) {
    targetQuery = targetQuery.eq("slug", body.slug);
  } else {
    // Sync unsynced or oldest-period gurus first (e.g., Q1 2026 before Q3 2026)
    targetQuery = targetQuery
      .order("latest_period_end", { ascending: true, nullsFirst: true })
      .order("updated_at", { ascending: true })
      .limit(Math.min(body.batchSize ?? 6, 10));
  }

  const { data: targets, error: tErr } = await targetQuery;
  if (tErr || !targets) {
    return NextResponse.json(
      { error: tErr?.message || "구루 목록 조회 실패" },
      { status: 500 }
    );
  }

  // Build universe name -> ticker lookup once
  const { data: uRows } = await sb
    .from("screener_universe")
    .select("ticker, name")
    .limit(5000);
  const universeMap = buildNameToTickerMap(
    (uRows ?? []) as Array<{ ticker: string; name: string }>
  );

  const synced: Array<{ slug: string; holdings: number; periodEnd: string }> = [];
  const errors: Array<{ slug: string; error: string }> = [];

  for (const g of targets) {
    try {
      const { latest, previous } = await fetchLatestTwo13FFilings(String(g.cik));
      if (!latest) {
        errors.push({ slug: g.slug, error: "최근 13F-HR 공시 없음" });
        continue;
      }

      const prevByCusip = new Map<string, { shares: number; valueUsd: number; issuerName: string }>();
      for (const ph of previous?.holdings ?? []) {
        prevByCusip.set(ph.cusip, {
          shares: ph.shares,
          valueUsd: ph.valueUsd,
          issuerName: ph.issuerName,
        });
      }

      // Keep top 80 positions + sold positions for clean DB footprint
      const topHoldings = latest.holdings.slice(0, 80);
      const latestCusips = new Set(latest.holdings.map((h) => h.cusip));
      const soldRows: Array<{
        cusip: string;
        issuerName: string;
        prevShares: number;
      }> = [];
      for (const ph of (previous?.holdings ?? []).slice(0, 50)) {
        if (!latestCusips.has(ph.cusip)) {
          soldRows.push({
            cusip: ph.cusip,
            issuerName: ph.issuerName,
            prevShares: ph.shares,
          });
        }
      }

      const cusipToTicker = await resolveCusipsToTickers(
        [
          ...topHoldings.map((h) => ({ cusip: h.cusip, issuerName: h.issuerName })),
          ...soldRows.map((s) => ({ cusip: s.cusip, issuerName: s.issuerName })),
        ],
        universeMap
      );

      let newPositionsCount = 0;
      const upsertRows: Array<Record<string, unknown>> = [];

      for (const h of topHoldings) {
        const prev = prevByCusip.get(h.cusip);
        const prevShares = prev?.shares ?? 0;
        let actionType = "HOLD";
        let sharesChangePct: number | null = 0;
        if (!previous) {
          actionType = "HOLD";
          sharesChangePct = null;
        } else if (prevShares === 0) {
          actionType = "NEW";
          sharesChangePct = 100;
          newPositionsCount += 1;
        } else {
          const diffPct = ((h.shares - prevShares) / prevShares) * 100;
          sharesChangePct = Number(diffPct.toFixed(1));
          if (diffPct >= 1) actionType = "ADD";
          else if (diffPct <= -1) actionType = "TRIM";
          else actionType = "HOLD";
        }

        const weightPct =
          latest.totalValueUsd > 0
            ? Number(((h.valueUsd / latest.totalValueUsd) * 100).toFixed(2))
            : 0;
        const estAvgPrice =
          h.shares > 0 ? Number((h.valueUsd / h.shares).toFixed(2)) : null;

        upsertRows.push({
          guru_id: g.id,
          period_end: latest.periodEnd,
          filed_at: latest.filedAt,
          ticker: cusipToTicker.get(h.cusip) ?? null,
          cusip: h.cusip,
          issuer_name: h.issuerName,
          shares: h.shares,
          value_usd: h.valueUsd,
          portfolio_weight_pct: weightPct,
          prev_shares: prevShares,
          shares_change_pct: sharesChangePct,
          action_type: actionType,
          est_avg_price: estAvgPrice,
        });
      }

      for (const s of soldRows.slice(0, 20)) {
        upsertRows.push({
          guru_id: g.id,
          period_end: latest.periodEnd,
          filed_at: latest.filedAt,
          ticker: cusipToTicker.get(s.cusip) ?? null,
          cusip: s.cusip,
          issuer_name: s.issuerName,
          shares: 0,
          value_usd: 0,
          portfolio_weight_pct: 0,
          prev_shares: s.prevShares,
          shares_change_pct: -100,
          action_type: "SOLD",
          est_avg_price: null,
        });
      }

      // Replace guru's latest period holdings cleanly
      await sb
        .from("guru_holdings")
        .delete()
        .eq("guru_id", g.id);

      if (upsertRows.length > 0) {
        await sb.from("guru_holdings").upsert(upsertRows, {
          onConflict: "guru_id,period_end,cusip",
        });
      }

      const top10Weight = Number(
        topHoldings
          .slice(0, 10)
          .reduce(
            (sum, h) =>
              sum +
              (latest.totalValueUsd > 0
                ? (h.valueUsd / latest.totalValueUsd) * 100
                : 0),
            0
          )
          .toFixed(1)
      );

      await sb
        .from("gurus")
        .update({
          aum_usd: latest.totalValueUsd,
          holdings_count: latest.holdings.length,
          top10_weight_pct: top10Weight,
          new_positions_count: newPositionsCount,
          latest_period_end: latest.periodEnd,
          latest_filed_at: latest.filedAt,
          prev_period_end: previous?.periodEnd ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", g.id);

      synced.push({
        slug: g.slug,
        holdings: topHoldings.length,
        periodEnd: latest.periodEnd,
      });
    } catch (e) {
      errors.push({
        slug: g.slug,
        error: e instanceof Error ? e.message : "동기화 오류",
      });
    }
  }

  return NextResponse.json({
    ok: true,
    syncedCount: synced.length,
    synced,
    errors,
  });
}
