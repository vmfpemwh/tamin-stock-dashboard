#!/usr/bin/env node
/**
 * Fast batch fetcher for US Screener Universe:
 *  1) yahoo-finance2 batch quote() in chunks of 200 (~12s for 5,500 tickers)
 *  2) Yahoo v8/finance/spark?range=3y&interval=1mo in chunks of 20 (~20s for 5,500 tickers)
 *
 * Usage: node scripts/fetch_yahoo_batch.mjs /tmp/screener_tickers.json /tmp/yahoo_batch_out.json
 */
import fs from "node:fs";
import pkg from "yahoo-finance2";

const YF = pkg;
const yf =
  typeof YF === "function"
    ? new YF({ suppressNotices: ["yahooSurvey"] })
    : YF;

const inPath = process.argv[2] || "/tmp/screener_tickers.json";
const outPath = process.argv[3] || "/tmp/yahoo_batch_out.json";

const tickers = JSON.parse(fs.readFileSync(inPath, "utf8"));
console.log(`[yahoo-batch] Total tickers: ${tickers.length}`);

const results = {};

// 1. Batch quote() in chunks of 200
const QUOTE_CHUNK = 200;
let quoteOk = 0;
for (let i = 0; i < tickers.length; i += QUOTE_CHUNK) {
  const chunk = tickers.slice(i, i + QUOTE_CHUNK);
  try {
    const arr = await yf.quote(chunk, {}, { validateResult: false });
    const list = Array.isArray(arr) ? arr : arr ? [arr] : [];
    for (const q of list) {
      if (!q || !q.symbol) continue;
      const sym = String(q.symbol).toUpperCase();
      results[sym] = {
        price: typeof q.regularMarketPrice === "number" ? q.regularMarketPrice : null,
        marketCap: typeof q.marketCap === "number" ? q.marketCap : null,
        trailingPE: typeof q.trailingPE === "number" ? q.trailingPE : null,
        forwardPE: typeof q.forwardPE === "number" ? q.forwardPE : null,
        priceToBook: typeof q.priceToBook === "number" ? q.priceToBook : null,
        epsTrailing: typeof q.epsTrailingTwelveMonths === "number" ? q.epsTrailingTwelveMonths : null,
        epsForward: typeof q.epsForward === "number" ? q.epsForward : null,
        high52w: typeof q.fiftyTwoWeekHigh === "number" ? q.fiftyTwoWeekHigh : null,
        low52w: typeof q.fiftyTwoWeekLow === "number" ? q.fiftyTwoWeekLow : null,
        divYieldPct:
          typeof q.trailingAnnualDividendYield === "number"
            ? q.trailingAnnualDividendYield * 100
            : typeof q.dividendYield === "number"
            ? q.dividendYield
            : null,
        shortName: q.longName || q.shortName || null,
        quoteType: q.quoteType || null,
      };
      quoteOk++;
    }
  } catch (err) {
    console.warn(`[yahoo-batch] quote chunk ${i} failed:`, err?.message || err);
  }
  if ((i / QUOTE_CHUNK) % 5 === 0) {
    console.log(`[yahoo-batch] quote progress: ${Math.min(i + QUOTE_CHUNK, tickers.length)}/${tickers.length} (${quoteOk} ok)`);
  }
}
console.log(`[yahoo-batch] quote done: ${quoteOk} symbols`);

// 2. Batch spark (3Y monthly closes) for active equity symbols with price > 0
const activeTickers = Object.keys(results).filter(
  (t) =>
    results[t].price &&
    results[t].price > 0 &&
    results[t].quoteType !== "ETF" &&
    results[t].quoteType !== "MUTUALFUND"
);
console.log(`[yahoo-batch] Fetching 3Y monthly spark for ${activeTickers.length} active stocks ...`);

const SPARK_CHUNK = 20;
const sparkChunks = [];
for (let i = 0; i < activeTickers.length; i += SPARK_CHUNK) {
  sparkChunks.push(activeTickers.slice(i, i + SPARK_CHUNK));
}

let sparkOk = 0;
let cursor = 0;
const CONCURRENCY = 6;

async function sparkWorker() {
  while (cursor < sparkChunks.length) {
    const idx = cursor++;
    const syms = sparkChunks[idx];
    const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${encodeURIComponent(
      syms.join(",")
    )}&range=3y&interval=1mo`;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const sym of syms) {
        const entry = data[sym];
        if (!entry || !Array.isArray(entry.close)) continue;
        const closes = entry.close.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
        if (closes.length < 2) continue;
        const cur = results[sym].price || closes[closes.length - 1];
        const retMonths = (m) => {
          const pos = closes.length - 1 - m;
          if (pos < 0 || !closes[pos] || closes[pos] <= 0) return null;
          return ((cur - closes[pos]) / closes[pos]) * 100;
        };
        const avg3y = closes.reduce((a, b) => a + b, 0) / closes.length;
        results[sym].return1m = retMonths(1);
        results[sym].return3m = retMonths(3);
        results[sym].return6m = retMonths(6);
        results[sym].return1y = retMonths(12);
        results[sym].avg3yPrice = avg3y;
        sparkOk++;
      }
    } catch {
      // skip transient timeout
    }
    if (idx % 40 === 0 && idx > 0) {
      console.log(`[yahoo-batch] spark progress: ${idx}/${sparkChunks.length} chunks (${sparkOk} ok)`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => sparkWorker()));
console.log(`[yahoo-batch] spark done: ${sparkOk} symbols`);

fs.writeFileSync(outPath, JSON.stringify(results));
console.log(`[yahoo-batch] Wrote ${outPath}`);
