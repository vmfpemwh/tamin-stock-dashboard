import { NextResponse } from "next/server";

export const maxDuration = 60;
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export interface PortfolioReturnPoint {
  date: string;
  twr_pct: number; // Cumulative Time-Weighted Return % from inception (cash-flow immune, TradingView style)
  sp500_twr_pct: number | null; // S&P 500 cumulative return % from same inception date
  return_pct: number; // Simple unrealized cost-basis return % (Pre-2022 LTCG Harvesting cost basis)
  market_value: number;
  cost_basis: number;
  gain_usd: number;
}

export interface PortfolioPerformancePayload {
  as_of_date: string;
  inception_date: string | null;
  current_twr_pct: number | null;
  current_cagr_pct: number | null;
  current_sp500_twr_pct: number | null;
  current_return_pct: number | null;
  current_market_value: number;
  current_cost_basis: number;
  current_gain_usd: number;
  total_dividends_usd: number;
  cash_balance_usd: number;
  ltcg_adjusted_tickers: string[];
  series: PortfolioReturnPoint[];
  source: string;
}

let perfCache: { ts: number; data: PortfolioPerformancePayload } | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000;

// 2022-12-27 LTCG Harvesting sell+rebuy wash pairs (ignore both legs so pre-harvesting cost basis stays intact)
const LTCG_HARVEST_DATE = "2022-12-27";
const LTCG_HARVEST_REBOUGHT_TICKERS = new Set(["TSLA", "AAPL", "TJX"]);

async function fetchDailyCloses(
  tickers: string[],
  startDate: string
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  if (tickers.length === 0) return result;

  const mod = await import("yahoo-finance2");
  const YahooFinance = mod.default as unknown as {
    new (opts?: Record<string, unknown>): {
      chart: (
        sym: string,
        opts: Record<string, unknown>
      ) => Promise<{
        quotes?: Array<{ date?: Date | string; close?: number | null }>;
      }>;
    };
  };
  const yf =
    typeof YahooFinance === "function"
      ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
      : (YahooFinance as unknown as {
          chart: (
            sym: string,
            opts: Record<string, unknown>
          ) => Promise<{
            quotes?: Array<{ date?: Date | string; close?: number | null }>;
          }>;
        });

  const batchSize = 8;
  for (let i = 0; i < tickers.length; i += batchSize) {
    const batch = tickers.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (sym) => {
        const ch = await yf.chart(sym, {
          period1: startDate,
          interval: "1d",
        });
        const map = new Map<string, number>();
        for (const q of ch.quotes ?? []) {
          if (!q.date || typeof q.close !== "number" || !Number.isFinite(q.close))
            continue;
          const dt = new Date(q.date);
          if (Number.isNaN(dt.getTime())) continue;
          map.set(dt.toISOString().slice(0, 10), Number(q.close.toFixed(4)));
        }
        return { sym, map };
      })
    );
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value.map.size > 0) {
        result.set(r.value.sym, r.value.map);
      }
    }
  }
  return result;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  if (!forceRefresh && perfCache && Date.now() - perfCache.ts < CACHE_TTL_MS) {
    return NextResponse.json(perfCache.data);
  }

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      as_of_date: new Date().toISOString().slice(0, 10),
      inception_date: null,
      current_twr_pct: null,
      current_cagr_pct: null,
      current_sp500_twr_pct: null,
      current_return_pct: null,
      current_market_value: 0,
      current_cost_basis: 0,
      current_gain_usd: 0,
      total_dividends_usd: 0,
      cash_balance_usd: 0,
      ltcg_adjusted_tickers: [],
      series: [],
      source: "Supabase 미연결",
    });
  }

  try {
    const sb = await createSupabaseServerClient();
    const [accountsRes, holdingsRes, overridesRes, txsRes, divsRes] = await Promise.all([
      sb.from("accounts").select("cash_balance"),
      sb.from("holdings").select("*"),
      sb.from("cost_basis_overrides").select("*"),
      sb
        .from("account_transactions")
        .select("*")
        .in("tx_type", ["BUY", "SELL"])
        .order("trade_date", { ascending: false })
        .limit(1000),
      sb
        .from("account_transactions")
        .select("trade_date, amount")
        .eq("tx_type", "DIVIDEND")
        .limit(1000),
    ]);

    const cashBalanceUsd = Number(
      (accountsRes.data ?? [])
        .reduce((s, a) => s + Number(a.cash_balance ?? 0), 0)
        .toFixed(2)
    );
    const divsByDate = new Map<string, number>();
    let totalDividendsUsd = 0;
    for (const d of divsRes.data ?? []) {
      const dt = String(d.trade_date ?? "").slice(0, 10);
      const amt = Math.abs(Number(d.amount ?? 0));
      if (!dt || !Number.isFinite(amt) || amt <= 0) continue;
      divsByDate.set(dt, (divsByDate.get(dt) ?? 0) + amt);
      totalDividendsUsd += amt;
    }
    totalDividendsUsd = Number(totalDividendsUsd.toFixed(2));

    const rawHoldings = holdingsRes.data ?? [];
    const rawOverrides = overridesRes.data ?? [];
    const rawTxs = txsRes.data ?? [];

    const overrideMap = new Map<string, { avg: number; total: number | null }>();
    const ltcgTickers = new Set<string>();
    for (const ov of rawOverrides) {
      const sym = String(ov.ticker).toUpperCase();
      overrideMap.set(`${ov.account_id}::${sym}`, {
        avg: Number(ov.true_avg_cost),
        total: ov.true_total_cost != null ? Number(ov.true_total_cost) : null,
      });
      ltcgTickers.add(sym);
    }

    // Aggregate current live holdings by ticker using Pre-LTCG true cost basis
    interface PosState {
      shares: number;
      costBasis: number;
      latestPrice: number | null;
    }
    const currentByTicker = new Map<string, PosState>();
    for (const h of rawHoldings) {
      const sym = String(h.ticker).toUpperCase();
      const shares = Number(h.shares ?? 0);
      if (shares <= 0) continue;
      const ov = overrideMap.get(`${h.account_id}::${sym}`);
      const avgCost = ov
        ? ov.avg
        : h.avg_cost != null
        ? Number(h.avg_cost)
        : 0;
      const costTotal = ov?.total != null ? ov.total : avgCost * shares;
      const mktPrice = h.market_price != null ? Number(h.market_price) : null;

      const prev = currentByTicker.get(sym) ?? {
        shares: 0,
        costBasis: 0,
        latestPrice: mktPrice,
      };
      prev.shares += shares;
      prev.costBasis += costTotal;
      if (mktPrice != null) prev.latestPrice = mktPrice;
      currentByTicker.set(sym, prev);
    }

    // Filter transactions: exclude 2022-12-27 LTCG Harvesting sell+rebuy wash pairs
    const cleanTxs = rawTxs
      .map((t) => ({
        date: String(t.trade_date).slice(0, 10),
        ticker: String(t.ticker).toUpperCase(),
        type: String(t.tx_type).toUpperCase() as "BUY" | "SELL",
        units: Math.abs(Number(t.units ?? 0)),
        price: t.price != null ? Number(t.price) : null,
        amount: t.amount != null ? Math.abs(Number(t.amount)) : null,
      }))
      .filter((t) => {
        if (
          t.date === LTCG_HARVEST_DATE &&
          LTCG_HARVEST_REBOUGHT_TICKERS.has(t.ticker)
        ) {
          return false;
        }
        return t.units > 0;
      });

    // Collect all tickers + S&P 500 (^GSPC) benchmark
    const allTickers = new Set<string>(currentByTicker.keys());
    for (const t of cleanTxs) allTickers.add(t.ticker);
    const fetchList = Array.from(new Set([...allTickers, "^GSPC"]));

    const earliestTxDate =
      cleanTxs.length > 0
        ? cleanTxs.reduce(
            (min, t) => (t.date < min ? t.date : min),
            cleanTxs[0].date
          )
        : "2022-01-01";
    const startDate =
      earliestTxDate < "2019-06-01" ? earliestTxDate : "2019-06-01";

    const priceMaps = await fetchDailyCloses(fetchList, startDate);

    // Use S&P 500 trading calendar as primary dates (fallback to union)
    const spxMap = priceMaps.get("^GSPC") ?? new Map<string, number>();
    const dateSet = new Set<string>();
    if (spxMap.size > 50) {
      for (const d of spxMap.keys()) {
        if (d >= earliestTxDate) dateSet.add(d);
      }
    } else {
      for (const m of priceMaps.values()) {
        for (const d of m.keys()) {
          if (d >= earliestTxDate) dateSet.add(d);
        }
      }
    }
    const tradingDates = Array.from(dateSet).sort();

    if (tradingDates.length === 0 || currentByTicker.size === 0) {
      return NextResponse.json({
        as_of_date: new Date().toISOString().slice(0, 10),
        inception_date: null,
        current_twr_pct: null,
        current_cagr_pct: null,
        current_sp500_twr_pct: null,
        current_return_pct: null,
        current_market_value: 0,
        current_cost_basis: 0,
        current_gain_usd: 0,
        total_dividends_usd: 0,
        cash_balance_usd: 0,
        ltcg_adjusted_tickers: Array.from(ltcgTickers),
        series: [],
        source: "Fidelity (SnapTrade + CSV + 2022 LTCG 보정)",
      });
    }

    // Group transactions by date
    const txsByDate = new Map<string, typeof cleanTxs>();
    for (const t of cleanTxs) {
      const list = txsByDate.get(t.date) ?? [];
      list.push(t);
      txsByDate.set(t.date, list);
    }

    // Carry-forward last known close price per ticker (and ^GSPC)
    const filledPrice = new Map<string, Map<string, number>>();
    for (const sym of fetchList) {
      const rawMap = priceMaps.get(sym);
      const out = new Map<string, number>();
      let lastPx: number | null = null;
      for (const d of tradingDates) {
        const px = rawMap?.get(d);
        if (px != null) lastPx = px;
        if (lastPx != null) out.set(d, lastPx);
      }
      let firstPx: number | null = null;
      for (let i = tradingDates.length - 1; i >= 0; i--) {
        const d = tradingDates[i];
        const px = out.get(d);
        if (px != null) firstPx = px;
        else if (firstPx != null) out.set(d, firstPx);
      }
      filledPrice.set(sym, out);
    }

    // PASS 1 (Backward walk from live holdings today):
    // Reconstruct exact end-of-day shares & Pre-LTCG cost basis snapshot for every trading date
    const state = new Map<string, { shares: number; costBasis: number }>();
    for (const [sym, p] of currentByTicker.entries()) {
      state.set(sym, { shares: p.shares, costBasis: p.costBasis });
    }

    const allTxDatesDesc = Array.from(txsByDate.keys()).sort((a, b) =>
      b.localeCompare(a)
    );
    let txCursor = 0;

    const reverseApplyTx = (t: (typeof cleanTxs)[number]) => {
      const cur = state.get(t.ticker) ?? { shares: 0, costBasis: 0 };
      const txCost =
        t.amount != null && t.amount > 0
          ? t.amount
          : t.price != null
          ? t.price * t.units
          : 0;
      if (t.type === "BUY") {
        const nextShares = Math.max(0, cur.shares - t.units);
        if (nextShares < 1e-4) {
          cur.shares = 0;
          cur.costBasis = 0;
        } else {
          cur.shares = nextShares;
          cur.costBasis = Math.max(0, cur.costBasis - txCost);
        }
      } else if (t.type === "SELL") {
        cur.shares += t.units;
        const unitCost =
          cur.shares > t.units && cur.costBasis > 0
            ? cur.costBasis / (cur.shares - t.units)
            : t.price ?? 0;
        cur.costBasis += unitCost * t.units;
      }
      state.set(t.ticker, cur);
    };

    interface DailySnapshot {
      date: string;
      sharesByTicker: Map<string, number>;
      marketValue: number;
      costBasis: number;
      isLastDay: boolean;
    }

    const dailySnapshotsDesc: DailySnapshot[] = [];

    for (let i = tradingDates.length - 1; i >= 0; i--) {
      const d = tradingDates[i];
      const isLastDay = i === tradingDates.length - 1;

      while (txCursor < allTxDatesDesc.length && allTxDatesDesc[txCursor] > d) {
        for (const tx of txsByDate.get(allTxDatesDesc[txCursor]) ?? []) {
          reverseApplyTx(tx);
        }
        txCursor++;
      }

      let totalMkt = 0;
      let totalCost = 0;
      const snapShares = new Map<string, number>();

      for (const [sym, pos] of state.entries()) {
        if (pos.shares <= 1e-4) continue;
        const px =
          isLastDay && currentByTicker.get(sym)?.latestPrice != null
            ? currentByTicker.get(sym)!.latestPrice!
            : filledPrice.get(sym)?.get(d);
        if (px == null) continue;
        snapShares.set(sym, pos.shares);
        totalMkt += pos.shares * px;
        totalCost += pos.costBasis;
      }

      if (totalCost > 50 && totalMkt > 0) {
        dailySnapshotsDesc.push({
          date: d,
          sharesByTicker: snapShares,
          marketValue: totalMkt,
          costBasis: totalCost,
          isLastDay,
        });
      }
    }

    const dailySnapshots = dailySnapshotsDesc.reverse();

    // PASS 2 (Forward walk): Compute exact Time-Weighted Return (TWR) & S&P 500 benchmark
    // Pure overnight market return on day t uses day (t-1)'s exact shares:
    //   r_t = ( sum(q_{t-1} * p_t) / sum(q_{t-1} * p_{t-1}) ) - 1
    // This completely eliminates cash-deposit dilution (e.g., 2025-2026 Roth IRA inflows).
    const series: PortfolioReturnPoint[] = [];
    let twrWealth = 1.0;
    const spxFilled = filledPrice.get("^GSPC");
    const spxBase =
      dailySnapshots.length > 0
        ? spxFilled?.get(dailySnapshots[0].date) ?? null
        : null;

    const getPx = (sym: string, d: string, isLast: boolean): number | null => {
      if (isLast && currentByTicker.get(sym)?.latestPrice != null) {
        return currentByTicker.get(sym)!.latestPrice!;
      }
      return filledPrice.get(sym)?.get(d) ?? null;
    };

    for (let i = 0; i < dailySnapshots.length; i++) {
      const snap = dailySnapshots[i];

      if (i > 0) {
        const prev = dailySnapshots[i - 1];
        let vStart = 0;
        let vEndHeld = 0;
        for (const [sym, q] of prev.sharesByTicker.entries()) {
          const pPrev = getPx(sym, prev.date, prev.isLastDay);
          const pCurr = getPx(sym, snap.date, snap.isLastDay);
          if (pPrev != null && pCurr != null && pPrev > 0) {
            vStart += q * pPrev;
            vEndHeld += q * pCurr;
          }
        }
        if (vStart > 0) {
          const divToday = divsByDate.get(snap.date) ?? 0;
          const dailyRet = (vEndHeld + divToday - vStart) / vStart;
          // Guard against single-day data corruption spikes
          if (dailyRet > -0.6 && dailyRet < 1.5) {
            twrWealth *= 1 + dailyRet;
          }
        }
      }

      const twrPct = (twrWealth - 1) * 100;
      const gain = snap.marketValue - snap.costBasis;
      const simpleRetPct = (gain / snap.costBasis) * 100;
      const spxNow = spxFilled?.get(snap.date) ?? null;
      const spxTwrPct =
        spxBase != null && spxNow != null && spxBase > 0
          ? Number((((spxNow - spxBase) / spxBase) * 100).toFixed(2))
          : null;

      series.push({
        date: snap.date,
        twr_pct: Number(twrPct.toFixed(2)),
        sp500_twr_pct: spxTwrPct,
        return_pct: Number(simpleRetPct.toFixed(2)),
        market_value: Number(snap.marketValue.toFixed(2)),
        cost_basis: Number(snap.costBasis.toFixed(2)),
        gain_usd: Number(gain.toFixed(2)),
      });
    }

    const first = series[0];
    const latest = series[series.length - 1];

    // Compute Annualized CAGR from inception date
    let cagrPct: number | null = null;
    if (first && latest && twrWealth > 0) {
      const years =
        (new Date(latest.date).getTime() - new Date(first.date).getTime()) /
        (365.25 * 86400 * 1000);
      if (years >= 0.25) {
        cagrPct = Number(((Math.pow(twrWealth, 1 / years) - 1) * 100).toFixed(2));
      }
    }

    const payload: PortfolioPerformancePayload = {
      as_of_date: latest?.date ?? new Date().toISOString().slice(0, 10),
      inception_date: first?.date ?? null,
      current_twr_pct: latest?.twr_pct ?? null,
      current_cagr_pct: cagrPct,
      current_sp500_twr_pct: latest?.sp500_twr_pct ?? null,
      current_return_pct: latest?.return_pct ?? null,
      current_market_value: latest?.market_value ?? 0,
      current_cost_basis: latest?.cost_basis ?? 0,
      current_gain_usd: latest?.gain_usd ?? 0,
      total_dividends_usd: totalDividendsUsd,
      cash_balance_usd: cashBalanceUsd,
      ltcg_adjusted_tickers: Array.from(ltcgTickers).sort(),
      series,
      source:
        "Fidelity 전 계좌 합산 · 배당·과거 청산 종목 포함 Total Return TWR & 2022 LTCG 이전 원가 기준 · 벤치마크 S&P 500 (^GSPC)",
    };

    perfCache = { ts: Date.now(), data: payload };
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        as_of_date: new Date().toISOString().slice(0, 10),
        inception_date: null,
        current_twr_pct: null,
        current_cagr_pct: null,
        current_sp500_twr_pct: null,
        current_return_pct: null,
        current_market_value: 0,
        current_cost_basis: 0,
        current_gain_usd: 0,
        total_dividends_usd: 0,
        cash_balance_usd: 0,
        ltcg_adjusted_tickers: [],
        series: [],
        source: "오류",
        error: err instanceof Error ? err.message : "수익률 계산 실패",
      },
      { status: 200 }
    );
  }
}
