import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

async function fetchYahooDailyClose(
  symbol: string,
  period1: string
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const mod = await import("yahoo-finance2");
    const YahooFinance = mod.default as unknown as {
      new (opts?: Record<string, unknown>): {
        chart: (
          sym: string,
          opts: Record<string, unknown>
        ) => Promise<{
          quotes?: Array<{
            date?: Date | string;
            close?: number | null;
            adjclose?: number | null;
          }>;
        }>;
      };
      chart?: (
        sym: string,
        opts: Record<string, unknown>
      ) => Promise<{
        quotes?: Array<{
          date?: Date | string;
          close?: number | null;
          adjclose?: number | null;
        }>;
      }>;
    };
    const yf =
      typeof YahooFinance === "function" && !YahooFinance.chart
        ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
        : YahooFinance;
    const res = await yf.chart!(symbol, { period1, interval: "1d" });
    for (const q of res.quotes ?? []) {
      const c = q.adjclose ?? q.close;
      if (!q.date || c == null || !Number.isFinite(c)) continue;
      const d =
        typeof q.date === "string"
          ? q.date.slice(0, 10)
          : q.date.toISOString().slice(0, 10);
      map.set(d, Number(c));
    }
  } catch {
    // ignore
  }
  return map;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ series: [] });
  }
  const sb = await createSupabaseServerClient();
  const [{ data: portfolio }, { data: txs }] = await Promise.all([
    sb.from("virtual_portfolios").select("*").eq("id", id).maybeSingle(),
    sb
      .from("virtual_transactions")
      .select("*")
      .eq("portfolio_id", id)
      .order("trade_date", { ascending: true }),
  ]);

  if (!portfolio) {
    return NextResponse.json({ error: "포트폴리오 없음" }, { status: 404 });
  }

  const txList = txs ?? [];
  if (txList.length === 0) {
    return NextResponse.json({ series: [] });
  }

  const startDate = String(txList[0].trade_date);
  const benchmark = String(portfolio.benchmark_ticker || "SPY").toUpperCase();
  const tickers = Array.from(
    new Set(
      txList
        .map((t: { ticker: string }) => t.ticker.toUpperCase())
        .filter((t) => t && t !== "CASH")
    )
  );

  // Fetch daily price series for benchmark + all tickers
  const symbols = Array.from(new Set([benchmark, ...tickers]));
  const histories = await Promise.all(
    symbols.map((s) => fetchYahooDailyClose(s, startDate))
  );
  const histBySym = new Map<string, Map<string, number>>();
  symbols.forEach((s, idx) => histBySym.set(s, histories[idx]));

  const benchMap = histBySym.get(benchmark) ?? new Map<string, number>();
  const dates = Array.from(benchMap.keys()).sort();
  if (dates.length === 0) {
    return NextResponse.json({ series: [] });
  }

  // Forward-fill ticker prices across trading dates
  const lastPrice = new Map<string, number>();
  let txIdx = 0;
  let cash = Number(portfolio.initial_cash ?? 100000);
  let netDeposits = cash;
  const sharesMap = new Map<string, number>();

  const benchStart = benchMap.get(dates[0]) ?? 1;
  const series: Array<{
    date: string;
    portfolioReturnPct: number;
    benchmarkReturnPct: number;
    equityUsd: number;
  }> = [];

  for (const d of dates) {
    // Apply transactions on or before date d
    while (txIdx < txList.length && String(txList[txIdx].trade_date) <= d) {
      const tx = txList[txIdx];
      const tk = String(tx.ticker).toUpperCase();
      const sh = Number(tx.shares ?? 0);
      const pr = Number(tx.price ?? 0);
      const fee = Number(tx.fee ?? 0);
      if (tx.tx_type === "BUY") {
        cash -= sh * pr + fee;
        sharesMap.set(tk, (sharesMap.get(tk) ?? 0) + sh);
        if (!lastPrice.has(tk)) lastPrice.set(tk, pr);
      } else if (tx.tx_type === "SELL") {
        cash += sh * pr - fee;
        sharesMap.set(tk, Math.max(0, (sharesMap.get(tk) ?? 0) - sh));
      } else if (tx.tx_type === "DIVIDEND") {
        cash += sh > 0 ? sh * pr : pr;
      } else if (tx.tx_type === "CASH_IN") {
        cash += pr;
        netDeposits += pr;
      } else if (tx.tx_type === "CASH_OUT") {
        cash -= pr;
        netDeposits -= pr;
      }
      txIdx++;
    }

    let holdingsVal = 0;
    for (const [tk, sh] of sharesMap.entries()) {
      if (sh <= 1e-6) continue;
      const p = histBySym.get(tk)?.get(d);
      if (p != null) lastPrice.set(tk, p);
      holdingsVal += sh * (lastPrice.get(tk) ?? 0);
    }

    const equity = holdingsVal + Math.max(0, cash);
    const portRet = netDeposits > 0 ? ((equity - netDeposits) / netDeposits) * 100 : 0;
    const benchVal = benchMap.get(d) ?? benchStart;
    const benchRet = benchStart > 0 ? ((benchVal - benchStart) / benchStart) * 100 : 0;

    series.push({
      date: d,
      portfolioReturnPct: Number(portRet.toFixed(2)),
      benchmarkReturnPct: Number(benchRet.toFixed(2)),
      equityUsd: Number(equity.toFixed(2)),
    });
  }

  return NextResponse.json({
    benchmark,
    series,
  });
}
