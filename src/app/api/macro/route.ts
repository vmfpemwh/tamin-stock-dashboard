import { NextResponse } from "next/server";
import { MacroHistoryPayload, MacroSeriesPoint, MacroSnapshot } from "@/lib/types";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

const CNN_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: "https://edition.cnn.com/markets/fear-and-greed",
};

let memCache: { ts: number; data: MacroHistoryPayload } | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000;

function toSeries(raw: Array<{ x?: number; y?: number }> | undefined): MacroSeriesPoint[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, number>();
  for (const pt of raw) {
    if (pt?.x == null || pt?.y == null || Number.isNaN(Number(pt.y))) continue;
    const date = new Date(pt.x).toISOString().slice(0, 10);
    byDate.set(date, Number(Number(pt.y).toFixed(2)));
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, value }));
}

async function fetchCboeVixSeries(): Promise<{
  series: MacroSeriesPoint[];
  lastModified: string | null;
}> {
  try {
    const res = await fetch(
      "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv",
      {
        headers: { "User-Agent": CNN_HEADERS["User-Agent"] },
        signal: AbortSignal.timeout(12000),
      }
    );
    if (!res.ok) return { series: [], lastModified: null };
    const lmHeader = res.headers.get("last-modified");
    const lmDate = lmHeader ? new Date(lmHeader) : null;
    const lastModified =
      lmDate && !Number.isNaN(lmDate.getTime()) ? lmDate.toISOString() : null;
    const txt = await res.text();
    const lines = txt.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return { series: [], lastModified };
    // Columns: DATE,OPEN,HIGH,LOW,CLOSE (MM/DD/YYYY)
    const rows: MacroSeriesPoint[] = [];
    for (const line of lines.slice(1)) {
      const cols = line.split(",");
      if (cols.length < 5) continue;
      const parts = cols[0].trim().split("/");
      if (parts.length !== 3) continue;
      const iso = `${parts[2]}-${parts[0].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
      const close = Number(cols[4]);
      if (Number.isFinite(close) && close > 0) {
        rows.push({ date: iso, value: Number(close.toFixed(2)) });
      }
    }
    return {
      series: rows.sort((a, b) => a.date.localeCompare(b.date)),
      lastModified,
    };
  } catch {
    return { series: [], lastModified: null };
  }
}

async function fetchTreasuryYearCsv(year: number): Promise<MacroSeriesPoint[]> {
  try {
    const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
    const res = await fetch(url, {
      headers: { "User-Agent": CNN_HEADERS["User-Agent"] },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const txt = await res.text();
    const lines = txt.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return [];
    const headers = lines[0]
      .split(",")
      .map((h) => h.replace(/"/g, "").trim().toLowerCase());
    const idx10y = headers.findIndex((h) => h === "10 yr");
    if (idx10y < 0) return [];

    const rows: MacroSeriesPoint[] = [];
    for (const line of lines.slice(1)) {
      const cols = line.split(",").map((c) => c.replace(/"/g, "").trim());
      const rawDate = cols[0];
      const rawVal = cols[idx10y];
      if (!rawDate || !rawVal) continue;
      const parts = rawDate.split("/");
      if (parts.length !== 3) continue;
      const iso = `${parts[2]}-${parts[0].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
      const val = Number(rawVal);
      if (Number.isFinite(val) && val > 0) {
        rows.push({ date: iso, value: Number(val.toFixed(2)) });
      }
    }
    return rows;
  } catch {
    return [];
  }
}

async function fetchUs10ySeries(): Promise<MacroSeriesPoint[]> {
  const curYear = new Date().getUTCFullYear();
  const years = [curYear - 4, curYear - 3, curYear - 2, curYear - 1, curYear];
  const chunks = await Promise.all(years.map((y) => fetchTreasuryYearCsv(y)));
  const byDate = new Map<string, number>();
  for (const list of chunks) {
    for (const pt of list) {
      byDate.set(pt.date, pt.value);
    }
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, value }));
}

async function fetchLiveMacroHistory(): Promise<MacroHistoryPayload> {
  // CNN Fear & Greed API supports starting from 2020-08-01 (Max ~6.4+ years)
  const [cnnRes, cboeVixRes, us10ySeries] = await Promise.all([
    fetch("https://production.dataviz.cnn.io/index/fearandgreed/graphdata/2020-08-01", {
      headers: CNN_HEADERS,
      signal: AbortSignal.timeout(12000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchCboeVixSeries(),
    fetchUs10ySeries(),
  ]);

  const cboeVixSeries = cboeVixRes.series;
  const fgSeries = toSeries(cnnRes?.fear_and_greed_historical?.data);
  const cnnVixSeries = toSeries(cnnRes?.market_volatility_vix?.data);
  const vixSeries = cboeVixSeries.length > 0 ? cboeVixSeries : cnnVixSeries;
  const sp500Series = toSeries(cnnRes?.market_momentum_sp500?.data);

  const fgMeta = cnnRes?.fear_and_greed ?? {};
  const lastVix = vixSeries[vixSeries.length - 1];
  const prevVix = vixSeries[vixSeries.length - 2];
  const lastSpx = sp500Series[sp500Series.length - 1];
  const prevSpx = sp500Series[sp500Series.length - 2];
  const last10y = us10ySeries[us10ySeries.length - 1];
  const prev10y = us10ySeries[us10ySeries.length - 2];

  const today = new Date().toISOString().slice(0, 10);
  const snapshot: MacroSnapshot = {
    as_of_date: today,
    fear_greed_score:
      fgMeta.score != null
        ? Number(Number(fgMeta.score).toFixed(1))
        : fgSeries[fgSeries.length - 1]?.value ?? null,
    fear_greed_rating: fgMeta.rating ?? null,
    fear_greed_prev_week:
      fgMeta.previous_1_week != null
        ? Number(Number(fgMeta.previous_1_week).toFixed(1))
        : null,
    vix_close: lastVix?.value ?? null,
    vix_change_pct:
      lastVix && prevVix && prevVix.value
        ? Number((((lastVix.value - prevVix.value) / prevVix.value) * 100).toFixed(2))
        : null,
    sp500_close: lastSpx?.value ?? null,
    sp500_change_pct:
      lastSpx && prevSpx && prevSpx.value
        ? Number((((lastSpx.value - prevSpx.value) / prevSpx.value) * 100).toFixed(2))
        : null,
    us10y_yield: last10y?.value ?? null,
    us10y_change_bps:
      last10y && prev10y
        ? Number(((last10y.value - prev10y.value) * 100).toFixed(1))
        : null,
    fetched_at: new Date().toISOString(),
  };

  if (
    isSupabaseServerConfigured() &&
    (snapshot.fear_greed_score != null || snapshot.us10y_yield != null)
  ) {
    try {
      const sb = await createSupabaseServerClient();
      await sb.from("macro_snapshots").upsert(
        {
          as_of_date: snapshot.as_of_date,
          fear_greed_score: snapshot.fear_greed_score,
          fear_greed_rating: snapshot.fear_greed_rating,
          fear_greed_prev_week: snapshot.fear_greed_prev_week,
          vix_close: snapshot.vix_close,
          vix_change_pct: snapshot.vix_change_pct,
          sp500_close: snapshot.sp500_close,
          sp500_change_pct: snapshot.sp500_change_pct,
          us10y_yield: snapshot.us10y_yield,
        },
        { onConflict: "as_of_date" }
      );
    } catch {
      // non-fatal
    }
  }

  return {
    snapshot,
    fear_greed_series: fgSeries,
    vix_series: vixSeries,
    sp500_series: sp500Series,
    us10y_series: us10ySeries,
    sources: {
      fear_greed: "CNN Business (Fear & Greed API, 2020.08~현재)",
      vix:
        cboeVixSeries.length > 0
          ? "CBOE Global Markets (VIX Official History, 1990~현재)"
          : "CNN Business (VIX Series)",
      sp500: "CNN Business / S&P 500",
      us10y: "U.S. Department of the Treasury (Daily Yield Curve)",
    },
    updated_timestamps: {
      fear_greed:
        typeof fgMeta.timestamp === "string" ? fgMeta.timestamp : null,
      vix: cboeVixRes.lastModified,
      vix_trade_date: lastVix?.date ?? null,
      sp500_trade_date: lastSpx?.date ?? null,
      us10y_trade_date: last10y?.date ?? null,
    },
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const refresh = searchParams.get("refresh") === "1";

  if (!refresh && memCache && Date.now() - memCache.ts < CACHE_TTL_MS) {
    return NextResponse.json(memCache.data);
  }

  const data = await fetchLiveMacroHistory();
  memCache = { ts: Date.now(), data };
  return NextResponse.json(data);
}
