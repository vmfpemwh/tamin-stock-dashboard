import { NextResponse } from "next/server";

export const maxDuration = 60;
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  BeneficialOwnerRow,
  fetch3SpreadBeneficialOwners,
  fetch3SpreadInstitutionalHistory,
  fetchForm4Batch,
  fetchSecSharesOutstandingHistory,
  fetchYahooPriceAndSplits,
  InstHistoryPoint,
  listSecForm4Filings,
  lookupSecCikSafe,
  OwnershipCacheData,
  RawInsiderTx,
  SplitEvent,
} from "@/lib/sec-ownership";

interface EnrichedInsiderTx extends RawInsiderTx {
  tradePct: number | null; // shares / sharesBefore * 100
  isNewPosition: boolean;
  priceChangePct: number | null; // (currentPrice - price) / price * 100
}

interface WindowSummary {
  key: string;
  label: string;
  days: number | null;
  buy10b5Shares: number;
  buyOtherShares: number;
  sell10b5Shares: number;
  sellOtherShares: number;
  buyTotalShares: number;
  sellTotalShares: number;
  buyCount: number;
  sellCount: number;
  buyValue: number;
  sellValue: number;
}

interface MonthlyInsiderPoint {
  month: string; // YYYY-MM
  price: number | null;
  buy10b5Shares: number;
  buyOtherShares: number;
  sell10b5Shares: number;
  sellOtherShares: number;
  buy10b5Count: number;
  buyOtherCount: number;
  sell10b5Count: number;
  sellOtherCount: number;
  buyValue: number;
  sellValue: number;
}

interface InstitutionRow {
  organization: string;
  shortName: string;
  pctHeld: number;
  position: number;
  value: number;
  pctChange: number | null;
  reportDate: string;
}

const CACHE_VERSION = 5;
const CACHE_TTL_MS = 24 * 3600 * 1000;

function shortenOrg(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length <= 22) return clean;
  return `${clean.slice(0, 20)}..`;
}

function classifyYahooTx(text: string): "Buy" | "Sale" | "Grant" | "Other" {
  const lower = text.toLowerCase();
  if (lower.includes("purchase") || lower.includes("buy")) return "Buy";
  if (lower.includes("sale") || lower.includes("sell")) return "Sale";
  if (
    lower.includes("award") ||
    lower.includes("grant") ||
    lower.includes("option")
  )
    return "Grant";
  return "Other";
}

function adjustTxForSplits(
  tx: RawInsiderTx,
  splits: SplitEvent[],
  currentPrice: number | null
): EnrichedInsiderTx {
  let factor = 1;
  const refDate = tx.filingDate || tx.date;
  for (const sp of splits) {
    if (refDate < sp.date && sp.ratio > 0) {
      factor *= sp.ratio;
    }
  }

  const adjShares = factor === 1 ? tx.shares : Math.max(1, Math.round(tx.shares * factor));
  const adjBefore =
    tx.sharesBefore != null
      ? factor === 1
        ? tx.sharesBefore
        : Math.round(tx.sharesBefore * factor)
      : null;
  const adjAfter =
    tx.sharesOwnedAfter != null
      ? factor === 1
        ? tx.sharesOwnedAfter
        : Math.round(tx.sharesOwnedAfter * factor)
      : null;
  const adjPrice =
    tx.price != null && factor > 0
      ? Number((tx.price / factor).toFixed(4))
      : null;

  let tradePct: number | null = null;
  let isNewPosition = false;
  if (adjBefore != null) {
    if (adjBefore > 0) {
      tradePct = Number(((adjShares / adjBefore) * 100).toFixed(2));
    } else if (adjShares > 0 && (tx.action === "Buy" || tx.acqDisp === "A")) {
      isNewPosition = true;
    }
  }

  const priceChangePct =
    currentPrice != null && adjPrice != null && adjPrice > 0
      ? Number((((currentPrice - adjPrice) / adjPrice) * 100).toFixed(2))
      : null;

  return {
    ...tx,
    shares: adjShares,
    sharesBefore: adjBefore,
    sharesOwnedAfter: adjAfter,
    price: adjPrice,
    tradePct,
    isNewPosition,
    priceChangePct,
  };
}

function buildWindows(txs: RawInsiderTx[]): WindowSummary[] {
  const defs: Array<{ key: string; label: string; days: number | null }> = [
    { key: "1D", label: "1 DAY", days: 1 },
    { key: "1W", label: "1 WEEK", days: 7 },
    { key: "1M", label: "1 MONTH", days: 30 },
    { key: "3M", label: "3 MONTHS", days: 90 },
    { key: "6M", label: "6 MONTHS", days: 180 },
    { key: "1Y", label: "1 YEAR", days: 365 },
    { key: "2Y", label: "2 YEARS", days: 730 },
    { key: "3Y", label: "3 YEARS", days: 1095 },
    { key: "5Y", label: "5 YEARS", days: 1825 },
    { key: "ALL", label: "ALL", days: null },
  ];

  const nowMs = Date.now();
  const openMarket = txs.filter(
    (t) => t.date && (t.action === "Buy" || t.action === "Sale")
  );

  return defs.map((d) => {
    const cutoff =
      d.days != null
        ? new Date(nowMs - d.days * 86400 * 1000).toISOString().slice(0, 10)
        : null;

    let buy10b5Shares = 0;
    let buyOtherShares = 0;
    let sell10b5Shares = 0;
    let sellOtherShares = 0;
    let buyCount = 0;
    let sellCount = 0;
    let buyValue = 0;
    let sellValue = 0;

    for (const tx of openMarket) {
      if (cutoff && tx.date < cutoff) continue;
      if (tx.action === "Buy") {
        buyCount += 1;
        buyValue += tx.value;
        if (tx.is10b5One) buy10b5Shares += tx.shares;
        else buyOtherShares += tx.shares;
      } else if (tx.action === "Sale") {
        sellCount += 1;
        sellValue += tx.value;
        if (tx.is10b5One) sell10b5Shares += tx.shares;
        else sellOtherShares += tx.shares;
      }
    }

    return {
      key: d.key,
      label: d.label,
      days: d.days,
      buy10b5Shares,
      buyOtherShares,
      sell10b5Shares,
      sellOtherShares,
      buyTotalShares: buy10b5Shares + buyOtherShares,
      sellTotalShares: sell10b5Shares + sellOtherShares,
      buyCount,
      sellCount,
      buyValue: Math.round(buyValue),
      sellValue: Math.round(sellValue),
    };
  });
}

function buildMonthlySeries(
  txs: RawInsiderTx[],
  monthlyPrices: Array<{ month: string; close: number }>
): MonthlyInsiderPoint[] {
  const map = new Map<string, MonthlyInsiderPoint>();

  const ensure = (ym: string) => {
    let row = map.get(ym);
    if (!row) {
      row = {
        month: ym,
        price: null,
        buy10b5Shares: 0,
        buyOtherShares: 0,
        sell10b5Shares: 0,
        sellOtherShares: 0,
        buy10b5Count: 0,
        buyOtherCount: 0,
        sell10b5Count: 0,
        sellOtherCount: 0,
        buyValue: 0,
        sellValue: 0,
      };
      map.set(ym, row);
    }
    return row;
  };

  for (const p of monthlyPrices) {
    const row = ensure(p.month);
    row.price = p.close;
  }

  for (const tx of txs) {
    if (!tx.date || (tx.action !== "Buy" && tx.action !== "Sale")) continue;
    const ym = tx.date.slice(0, 7);
    const row = ensure(ym);
    if (tx.action === "Buy") {
      row.buyValue += tx.value;
      if (tx.is10b5One) {
        row.buy10b5Shares += tx.shares;
        row.buy10b5Count += 1;
      } else {
        row.buyOtherShares += tx.shares;
        row.buyOtherCount += 1;
      }
    } else {
      row.sellValue += tx.value;
      if (tx.is10b5One) {
        row.sell10b5Shares += tx.shares;
        row.sell10b5Count += 1;
      } else {
        row.sellOtherShares += tx.shares;
        row.sellOtherCount += 1;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

export async function GET(
  req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();
  const url = new URL(req.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const loadMore = url.searchParams.get("more") === "1";

  try {
    let dbCache: OwnershipCacheData | null = null;
    let stockExistsInDb = false;
    let sb: Awaited<ReturnType<typeof createSupabaseServerClient>> | null = null;

    if (isSupabaseServerConfigured()) {
      try {
        sb = await createSupabaseServerClient();
        const { data } = await sb
          .from("stocks")
          .select("ticker, ownership_cache_json")
          .eq("ticker", upper)
          .maybeSingle();
        if (data) {
          stockExistsInDb = true;
          const raw = data.ownership_cache_json as OwnershipCacheData | null;
          if (raw && raw.version === CACHE_VERSION) {
            dbCache = raw;
          }
        }
      } catch {
        // continue without cache
      }
    }

    const [yahooSummaryResult, priceAndSplits, cik] = await Promise.all([
      (async () => {
        try {
          const mod = await import("yahoo-finance2");
          const YahooFinance = mod.default as unknown as {
            new (opts?: Record<string, unknown>): {
              quoteSummary: (
                sym: string,
                opts: Record<string, unknown>
              ) => Promise<Record<string, unknown>>;
            };
          };
          const yf =
            typeof YahooFinance === "function"
              ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
              : (YahooFinance as unknown as {
                  quoteSummary: (
                    sym: string,
                    opts: Record<string, unknown>
                  ) => Promise<Record<string, unknown>>;
                });
          return (await yf.quoteSummary(upper, {
            modules: [
              "price",
              "majorHoldersBreakdown",
              "institutionOwnership",
              "insiderTransactions",
              "netSharePurchaseActivity",
            ],
          })) as Record<string, Record<string, unknown> | undefined>;
        } catch {
          return {} as Record<string, Record<string, unknown> | undefined>;
        }
      })(),
      fetchYahooPriceAndSplits(upper),
      dbCache?.cik ? Promise.resolve(dbCache.cik) : lookupSecCikSafe(upper),
    ]);

    const priceMod = yahooSummaryResult.price ?? {};
    const currentPrice =
      typeof priceMod.regularMarketPrice === "number" &&
      Number.isFinite(priceMod.regularMarketPrice)
        ? Number(priceMod.regularMarketPrice.toFixed(2))
        : priceAndSplits.latestPrice;

    const mh = yahooSummaryResult.majorHoldersBreakdown ?? {};
    const net = yahooSummaryResult.netSharePurchaseActivity ?? {};
    const instObj = yahooSummaryResult.institutionOwnership ?? {};
    const yahooInsiderObj = yahooSummaryResult.insiderTransactions ?? {};

    const insidersPct =
      typeof mh.insidersPercentHeld === "number"
        ? Number((mh.insidersPercentHeld * 100).toFixed(2))
        : null;
    const institutionsPct =
      typeof mh.institutionsPercentHeld === "number"
        ? Number((mh.institutionsPercentHeld * 100).toFixed(2))
        : null;
    const institutionsFloatPct =
      typeof mh.institutionsFloatPercentHeld === "number"
        ? Number((mh.institutionsFloatPercentHeld * 100).toFixed(2))
        : null;
    const institutionsCount =
      typeof mh.institutionsCount === "number" ? mh.institutionsCount : null;

    const rawInstList = Array.isArray(instObj.ownershipList)
      ? (instObj.ownershipList as Array<Record<string, unknown>>)
      : [];

    const topInstitutions: InstitutionRow[] = rawInstList
      .slice(0, 10)
      .map((item) => {
        const org = String(item.organization ?? "").trim();
        const dt = item.reportDate ? new Date(String(item.reportDate)) : null;
        return {
          organization: org,
          shortName: shortenOrg(org),
          pctHeld:
            typeof item.pctHeld === "number"
              ? Number((item.pctHeld * 100).toFixed(2))
              : 0,
          position: typeof item.position === "number" ? item.position : 0,
          value: typeof item.value === "number" ? item.value : 0,
          pctChange:
            typeof item.pctChange === "number"
              ? Number((item.pctChange * 100).toFixed(2))
              : null,
          reportDate:
            dt && !Number.isNaN(dt.getTime()) ? dt.toISOString().slice(0, 10) : "",
        };
      });

    const cacheAgeMs = dbCache?.updatedAt
      ? Date.now() - new Date(dbCache.updatedAt).getTime()
      : Infinity;
    const needsSecFetch =
      Boolean(cik) &&
      (!dbCache || forceRefresh || loadMore || cacheAgeMs > CACHE_TTL_MS);

    let transactions: RawInsiderTx[] = dbCache?.transactions ?? [];
    let parsedAccessions: string[] = dbCache?.parsedAccessions ?? [];
    let totalForm4Available = dbCache?.totalForm4Available ?? 0;
    let sharesHistory = dbCache?.sharesHistory ?? [];
    let instHistory: InstHistoryPoint[] = dbCache?.instHistory ?? [];
    let beneficialOwners: BeneficialOwnerRow[] = dbCache?.beneficialOwners ?? [];
    let dataSource = cik
      ? "SEC EDGAR Form 4 원본 XML + Yahoo Finance 주가"
      : "Yahoo Finance (비미국 상장사)";

    if (cik && needsSecFetch) {
      const [{ filings, totalCount }, freshShares] = await Promise.all([
        listSecForm4Filings(cik, loadMore),
        sharesHistory.length === 0 || forceRefresh || cacheAgeMs > CACHE_TTL_MS
          ? fetchSecSharesOutstandingHistory(cik, priceAndSplits.splits)
          : Promise.resolve(sharesHistory),
      ]);

      totalForm4Available = totalCount;
      if (freshShares.length > 0) {
        sharesHistory = freshShares;
      }

      const existingSet = new Set(parsedAccessions);
      const batchLimit = loadMore ? 120 : dbCache ? 40 : 84;
      const { newTxs, fetchedAccessions } = await fetchForm4Batch(
        filings,
        existingSet,
        batchLimit
      );

      if (fetchedAccessions.length > 0) {
        for (const acc of fetchedAccessions) existingSet.add(acc);
        parsedAccessions = Array.from(existingSet);

        const txById = new Map<string, RawInsiderTx>();
        for (const t of transactions) txById.set(t.id, t);
        for (const t of newTxs) txById.set(t.id, t);
        transactions = Array.from(txById.values()).sort((a, b) =>
          b.date.localeCompare(a.date)
        );
      }
    }

    // Optional: pull multi-year historical 13F institutional ownership & SC 13D/13G 5%+ owners via 3Spread API
    const has3SpreadKey = Boolean(process.env.THREESPREAD_API_KEY?.trim());
    const has3SpreadData = instHistory.some((h) => h.source === "3Spread SEC 13F");
    const needInstHist =
      has3SpreadKey &&
      sharesHistory.length > 0 &&
      (!has3SpreadData || forceRefresh);
    const needBeneficial =
      has3SpreadKey &&
      (dbCache?.beneficialOwners == null || forceRefresh || cacheAgeMs > CACHE_TTL_MS);

    if (needInstHist || needBeneficial) {
      const [spreadHistory, spreadOwners] = await Promise.all([
        needInstHist
          ? fetch3SpreadInstitutionalHistory(
              upper,
              sharesHistory,
              priceAndSplits.splits
            )
          : Promise.resolve([]),
        needBeneficial
          ? fetch3SpreadBeneficialOwners(upper)
          : Promise.resolve(null),
      ]);

      if (spreadHistory.length > 0) {
        const byMonth = new Map<string, InstHistoryPoint>();
        for (const p of instHistory) byMonth.set(p.date.slice(0, 7), p);
        for (const p of spreadHistory) byMonth.set(p.date.slice(0, 7), p);
        instHistory = Array.from(byMonth.values()).sort((a, b) =>
          a.date.localeCompare(b.date)
        );
      }
      if (spreadOwners != null) {
        beneficialOwners = spreadOwners;
      }
    }

    // Fallback to Yahoo Finance transactions if non-US ticker
    if (transactions.length === 0) {
      const rawTxList = Array.isArray(yahooInsiderObj.transactions)
        ? (yahooInsiderObj.transactions as Array<Record<string, unknown>>)
        : [];
      if (rawTxList.length > 0) {
        dataSource = "Yahoo Finance (SEC Form 4 미등록/비미국 종목)";
        transactions = rawTxList
          .map((tx, i) => {
            const dt = tx.startDate ? new Date(String(tx.startDate)) : null;
            const text = String(tx.transactionText ?? "").trim();
            const shares = typeof tx.shares === "number" ? tx.shares : 0;
            const value = typeof tx.value === "number" ? tx.value : 0;
            const action = classifyYahooTx(text);
            return {
              id: `yf-${i}`,
              accession: "",
              filingDate:
                dt && !Number.isNaN(dt.getTime())
                  ? dt.toISOString().slice(0, 10)
                  : "",
              date:
                dt && !Number.isNaN(dt.getTime())
                  ? dt.toISOString().slice(0, 10)
                  : "",
              filerName: String(tx.filerName ?? "").trim(),
              filerRelation: String(tx.filerRelation ?? "").trim(),
              code: action === "Buy" ? "P" : action === "Sale" ? "S" : "",
              acqDisp: action === "Buy" ? ("A" as const) : action === "Sale" ? ("D" as const) : ("" as const),
              action,
              is10b5One: /10b5-1/i.test(text),
              shares,
              sharesBefore: null,
              sharesOwnedAfter: null,
              ownershipType:
                String(tx.ownership ?? "").toUpperCase() === "D"
                  ? ("Direct" as const)
                  : String(tx.ownership ?? "").toUpperCase() === "I"
                  ? ("Indirect" as const)
                  : ("" as const),
              ownershipNote: "",
              price:
                shares > 0 && value > 0 ? Number((value / shares).toFixed(2)) : null,
              value,
              secUrl: "",
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
      }
    }

    // Auto-accumulate today's institutional ownership snapshot into Supabase history
    const todayIso = new Date().toISOString().slice(0, 10);
    if (institutionsPct != null) {
      const latestSharesM =
        sharesHistory.length > 0
          ? sharesHistory[sharesHistory.length - 1].sharesM
          : null;
      const instSharesM =
        latestSharesM != null
          ? Number(((latestSharesM * institutionsPct) / 100).toFixed(3))
          : null;
      const monthPrefix = todayIso.slice(0, 7);
      const filtered = instHistory.filter((p) => !p.date.startsWith(monthPrefix));
      filtered.push({
        date: todayIso,
        pct: institutionsPct,
        sharesM: instSharesM,
        source: "Yahoo Finance Snapshot",
      });
      instHistory = filtered.sort((a, b) => a.date.localeCompare(b.date));
    }

    const nowIso = new Date().toISOString();
    if (
      sb &&
      stockExistsInDb &&
      (needsSecFetch || !dbCache || institutionsPct != null)
    ) {
      const nextCache: OwnershipCacheData = {
        version: CACHE_VERSION,
        cik,
        updatedAt: nowIso,
        totalForm4Available,
        parsedAccessions,
        transactions,
        sharesHistory,
        instHistory,
        beneficialOwners,
      };
      try {
        await sb
          .from("stocks")
          .update({ ownership_cache_json: nextCache })
          .eq("ticker", upper);
      } catch {
        // ignore cache write error
      }
    }

    const adjustedTxs = transactions.map((tx) =>
      adjustTxForSplits(tx, priceAndSplits.splits, currentPrice)
    );

    const windows = buildWindows(adjustedTxs);
    const monthlySeries = buildMonthlySeries(
      adjustedTxs,
      priceAndSplits.monthlyPrices
    );

    const openMarketDates = adjustedTxs
      .filter((t) => t.date && (t.action === "Buy" || t.action === "Sale"))
      .map((t) => t.date)
      .sort();

    return NextResponse.json({
      ticker: upper,
      currentPrice,
      source: dataSource,
      meta: {
        cik,
        totalForm4Available,
        parsedForm4Count: parsedAccessions.length,
        hasMoreForm4: totalForm4Available > parsedAccessions.length,
        oldestTxDate:
          adjustedTxs.length > 0
            ? adjustedTxs[adjustedTxs.length - 1].date
            : null,
        newestTxDate: adjustedTxs.length > 0 ? adjustedTxs[0].date : null,
        oldestOpenMarketDate: openMarketDates[0] ?? null,
        splitsCount: priceAndSplits.splits.length,
        has3SpreadKey,
        updatedAt: nowIso,
        fromCache: !needsSecFetch && Boolean(dbCache),
      },
      breakdown: {
        insidersPct,
        institutionsPct,
        institutionsFloatPct,
        institutionsCount,
        netInstBuyingPct:
          typeof net.netInstBuyingPercent === "number"
            ? Number((net.netInstBuyingPercent * 100).toFixed(2))
            : null,
      },
      windows,
      monthlySeries,
      transactions: adjustedTxs.slice(0, 250),
      sharesHistory,
      instHistory,
      beneficialOwners,
      topInstitutions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ticker: upper,
        currentPrice: null,
        error: err instanceof Error ? err.message : "지분 데이터 조회 실패",
        meta: null,
        breakdown: null,
        windows: [],
        monthlySeries: [],
        transactions: [],
        sharesHistory: [],
        instHistory: [],
        beneficialOwners: [],
        topInstitutions: [],
      },
      { status: 200 }
    );
  }
}
