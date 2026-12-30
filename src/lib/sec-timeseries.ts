import { getSecCik, getSecUserAgent } from "@/lib/sec";

const SEC_UA = getSecUserAgent();

export type ChartRange = "6M" | "1Y" | "3Y" | "5Y" | "10Y" | "MAX";
export type ChartFrequency = "daily" | "ttm" | "quarterly" | "annual";

interface XbrlFact {
  form?: string;
  fy?: number;
  fp?: string;
  val?: number;
  start?: string;
  end?: string;
  filed?: string;
}

interface SplitEvent {
  date: string; // YYYY-MM-DD
  ratio: number; // numerator / denominator (e.g., 20 for 20:1)
}

interface PricePoint {
  date: string;
  close: number; // split-adjusted
  adjClose: number; // split & div adjusted
}

interface RawPeriodData {
  endDate: string; // YYYY-MM-DD
  filedDate: string;
  label: string; // e.g., 2024 Q3 or FY2024
  revenue: number | null;
  grossProfit: number | null;
  cogs: number | null;
  operatingIncome: number | null;
  sga: number | null;
  rnd: number | null;
  da: number | null;
  ebitda: number | null;
  interestExpense: number | null;
  pretaxIncome: number | null;
  taxExpense: number | null;
  netIncome: number | null;
  dilutedEps: number | null;
  ocf: number | null;
  capex: number | null;
  dividendsPaid: number | null;
  // Balance sheet (point-in-time at endDate)
  cash: number | null;
  totalDebt: number | null;
  equity: number | null;
  totalAssets: number | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  shares: number | null; // split-adjusted to current share count
}

export interface TickerSeriesBundle {
  ticker: string;
  source: string;
  points: Array<Record<string, string | number | null>>;
}

interface CachedTickerRaw {
  ts: number;
  source: string;
  prices: PricePoint[];
  splits: SplitEvent[];
  annual: RawPeriodData[];
  quarterly: RawPeriodData[];
  ttm: RawPeriodData[];
}

const rawCache = new Map<string, CachedTickerRaw>();
const CACHE_TTL_MS = 30 * 60 * 1000;

function daysBetween(start: string, end: string): number {
  return (
    (new Date(end).getTime() - new Date(start).getTime()) / (1000 * 3600 * 24)
  );
}

function splitFactorAfter(filedOrRefDate: string, splits: SplitEvent[]): number {
  let factor = 1;
  for (const s of splits) {
    if (s.date > filedOrRefDate && Number.isFinite(s.ratio) && s.ratio > 0) {
      factor *= s.ratio;
    }
  }
  return factor;
}

async function fetchYahooPricesAndSplits(
  ticker: string
): Promise<{ prices: PricePoint[]; splits: SplitEvent[] }> {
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
          events?: {
            splits?: Array<{
              date?: Date | string | number;
              numerator?: number;
              denominator?: number;
            }>;
          };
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
        events?: {
          splits?: Array<{
            date?: Date | string | number;
            numerator?: number;
            denominator?: number;
          }>;
        };
      }>;
    };

    const yf =
      typeof YahooFinance === "function"
        ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
        : YahooFinance;

    const fifteenYearsAgo = new Date();
    fifteenYearsAgo.setFullYear(fifteenYearsAgo.getFullYear() - 15);

    const res = await yf.chart!(ticker, {
      period1: fifteenYearsAgo.toISOString().slice(0, 10),
      interval: "1d",
      events: "div,splits",
    });

    const prices: PricePoint[] = [];
    for (const q of res?.quotes ?? []) {
      if (!q.date) continue;
      const dt = new Date(q.date);
      if (Number.isNaN(dt.getTime())) continue;
      const close =
        typeof q.close === "number" && Number.isFinite(q.close)
          ? q.close
          : null;
      const adj =
        typeof q.adjclose === "number" && Number.isFinite(q.adjclose)
          ? q.adjclose
          : close;
      if (close == null || adj == null) continue;
      prices.push({
        date: dt.toISOString().slice(0, 10),
        close,
        adjClose: adj,
      });
    }

    const splits: SplitEvent[] = [];
    for (const sp of res?.events?.splits ?? []) {
      if (!sp.date || !sp.numerator || !sp.denominator) continue;
      const dt =
        typeof sp.date === "number"
          ? new Date(sp.date > 1e12 ? sp.date : sp.date * 1000)
          : new Date(sp.date);
      if (Number.isNaN(dt.getTime())) continue;
      splits.push({
        date: dt.toISOString().slice(0, 10),
        ratio: sp.numerator / sp.denominator,
      });
    }

    return { prices, splits };
  } catch {
    return { prices: [], splits: [] };
  }
}

interface ExtractedFlowFact {
  start: string;
  end: string;
  days: number;
  val: number;
  filed: string;
  priority: number;
  form: string;
}

interface ExtractedInstantFact {
  end: string;
  val: number;
  filed: string;
  priority: number;
  form: string;
}

function collectFlowFacts(
  factsRoot: Record<string, Record<string, { units?: Record<string, XbrlFact[]> }>>,
  tags: string[],
  unit: "USD" | "USD/shares" = "USD",
  splits: SplitEvent[] = [],
  adjustPerShare = false
): ExtractedFlowFact[] {
  const usGaap = factsRoot["us-gaap"] ?? {};
  const ifrs = factsRoot["ifrs-full"] ?? {};
  const bySpan = new Map<string, ExtractedFlowFact>();

  tags.forEach((tag, priority) => {
    const node = usGaap[tag] ?? ifrs[tag];
    if (!node?.units) return;
    const rows = node.units[unit] ?? [];
    for (const r of rows) {
      if (r.val == null || !r.start || !r.end) continue;
      if (r.form !== "10-K" && r.form !== "10-Q" && r.form !== "20-F") continue;
      const days = daysBetween(r.start, r.end);
      if (days < 65 || days > 400) continue;
      const key = `${r.start}_${r.end}`;
      const filed = r.filed ?? r.end;
      let val = Number(r.val);
      if (adjustPerShare && splits.length > 0) {
        val = val / splitFactorAfter(filed, splits);
      }
      const prev = bySpan.get(key);
      if (
        !prev ||
        priority < prev.priority ||
        (priority === prev.priority && filed > prev.filed)
      ) {
        bySpan.set(key, {
          start: r.start,
          end: r.end,
          days,
          val,
          filed,
          priority,
          form: r.form ?? "",
        });
      }
    }
  });

  return Array.from(bySpan.values());
}

function collectInstantFacts(
  factsRoot: Record<string, Record<string, { units?: Record<string, XbrlFact[]> }>>,
  tags: string[],
  unit: "USD" | "shares" = "USD",
  splits: SplitEvent[] = [],
  adjustShares = false
): Map<string, ExtractedInstantFact> {
  const usGaap = factsRoot["us-gaap"] ?? {};
  const ifrs = factsRoot["ifrs-full"] ?? {};
  const dei = factsRoot["dei"] ?? {};
  const byEnd = new Map<string, ExtractedInstantFact>();

  tags.forEach((tag, priority) => {
    const node = usGaap[tag] ?? ifrs[tag] ?? dei[tag];
    if (!node?.units) return;
    const rows = node.units[unit] ?? [];
    for (const r of rows) {
      if (r.val == null || !r.end) continue;
      if (r.form !== "10-K" && r.form !== "10-Q" && r.form !== "20-F") continue;
      const filed = r.filed ?? r.end;
      let val = Number(r.val);
      if (adjustShares && splits.length > 0) {
        val = val * splitFactorAfter(filed, splits);
      }
      const prev = byEnd.get(r.end);
      if (
        !prev ||
        priority < prev.priority ||
        (priority === prev.priority && filed > prev.filed)
      ) {
        byEnd.set(r.end, {
          end: r.end,
          val,
          filed,
          priority,
          form: r.form ?? "",
        });
      }
    }
  });

  return byEnd;
}

function deriveAnnualAndQuarterlyFlows(
  facts: ExtractedFlowFact[]
): {
  annual: Map<string, { val: number; filed: string }>;
  quarterly: Map<string, { val: number; filed: string }>;
} {
  const annual = new Map<string, { val: number; filed: string }>();
  const quarterly = new Map<string, { val: number; filed: string }>();
  const ytd6 = new Map<string, ExtractedFlowFact>();
  const ytd9 = new Map<string, ExtractedFlowFact>();

  for (const f of facts) {
    if (f.days >= 330 && f.days <= 400) {
      const prev = annual.get(f.end);
      if (!prev || f.filed > prev.filed) {
        annual.set(f.end, { val: f.val, filed: f.filed });
      }
    } else if (f.days >= 65 && f.days <= 115) {
      const prev = quarterly.get(f.end);
      if (!prev || f.filed > prev.filed) {
        quarterly.set(f.end, { val: f.val, filed: f.filed });
      }
    } else if (f.days >= 155 && f.days <= 210) {
      const prev = ytd6.get(f.end);
      if (!prev || f.filed > prev.filed) ytd6.set(f.end, f);
    } else if (f.days >= 245 && f.days <= 300) {
      const prev = ytd9.get(f.end);
      if (!prev || f.filed > prev.filed) ytd9.set(f.end, f);
    }
  }

  // Derive discrete Q2 from 6M YTD - Q1 if missing (common for Cash Flow items!)
  for (const [end, f6] of ytd6.entries()) {
    if (quarterly.has(end)) continue;
    const q1 = facts.find(
      (x) =>
        x.start === f6.start &&
        x.days >= 65 &&
        x.days <= 115 &&
        x.end < end
    );
    if (q1) {
      quarterly.set(end, { val: f6.val - q1.val, filed: f6.filed });
    }
  }

  // Derive discrete Q3 from 9M YTD - 6M YTD if missing
  for (const [end, f9] of ytd9.entries()) {
    if (quarterly.has(end)) continue;
    const f6 = Array.from(ytd6.values()).find(
      (x) => x.start === f9.start && x.end < end
    );
    if (f6) {
      quarterly.set(end, { val: f9.val - f6.val, filed: f9.filed });
    }
  }

  // Derive discrete Q4 from Annual - 9M YTD (or Annual - (Q1+Q2+Q3)) if missing
  for (const [end, ann] of annual.entries()) {
    if (quarterly.has(end)) continue;
    const annFact = facts.find((x) => x.end === end && x.days >= 330);
    if (!annFact) continue;
    const f9 = Array.from(ytd9.values()).find(
      (x) => x.start === annFact.start && x.end < end
    );
    if (f9) {
      quarterly.set(end, { val: ann.val - f9.val, filed: ann.filed });
    } else {
      const qs = Array.from(quarterly.entries())
        .filter(([qEnd]) => qEnd > annFact.start && qEnd < end)
        .sort((a, b) => a[0].localeCompare(b[0]));
      if (qs.length === 3) {
        const sum3 = qs.reduce((acc, [, v]) => acc + v.val, 0);
        quarterly.set(end, { val: ann.val - sum3, filed: ann.filed });
      }
    }
  }

  return { annual, quarterly };
}

function getClosestInstant(
  map: Map<string, ExtractedInstantFact>,
  endDate: string
): number | null {
  const exact = map.get(endDate);
  if (exact) return exact.val;
  // Allow +/- 12 days tolerance for 52/53-week calendars
  const targetMs = new Date(endDate).getTime();
  let best: { diff: number; val: number } | null = null;
  for (const [k, v] of map.entries()) {
    const diff = Math.abs(new Date(k).getTime() - targetMs);
    if (diff <= 12 * 86400 * 1000 && (!best || diff < best.diff)) {
      best = { diff, val: v.val };
    }
  }
  return best ? best.val : null;
}

function quarterLabel(dateStr: string): string {
  const y = dateStr.slice(0, 4);
  const m = Number(dateStr.slice(5, 7));
  const q = Math.ceil(m / 3);
  return `${y} Q${q}`;
}

async function fetchSecRawPeriods(
  ticker: string,
  splits: SplitEvent[]
): Promise<{
  annual: RawPeriodData[];
  quarterly: RawPeriodData[];
  ttm: RawPeriodData[];
  cik: string | null;
}> {
  const cik = await getSecCik(ticker);
  if (!cik) return { annual: [], quarterly: [], ttm: [], cik: null };

  const res = await fetch(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
    {
      headers: { "User-Agent": SEC_UA },
      signal: AbortSignal.timeout(18000),
    }
  );
  if (!res.ok) return { annual: [], quarterly: [], ttm: [], cik };

  const json = await res.json();
  const facts = json.facts ?? {};

  const rev = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "Revenue",
    ])
  );
  const gp = deriveAnnualAndQuarterlyFlows(collectFlowFacts(facts, ["GrossProfit"]));
  const cogs = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "CostOfGoodsAndServicesSold",
      "CostOfGoodsSold",
      "CostOfRevenue",
    ])
  );
  const ebit = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "OperatingIncomeLoss",
      "ProfitLossFromOperatingActivities",
    ])
  );
  const sga = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "SellingGeneralAndAdministrativeExpense",
      "OperatingExpenses",
    ])
  );
  const rnd = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, ["ResearchAndDevelopmentExpense"])
  );
  const da = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "DepreciationDepletionAndAmortization",
      "DepreciationAndAmortization",
      "Depreciation",
    ])
  );
  const intExp = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "InterestExpense",
      "InterestExpenseDebt",
      "InterestExpenseNonoperating",
    ])
  );
  const pretax = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    ])
  );
  const tax = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, ["IncomeTaxExpenseBenefit"])
  );
  const netInc = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "NetIncomeLoss",
      "ProfitLoss",
      "NetIncomeLossAvailableToCommonStockholdersBasic",
    ])
  );
  const eps = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(
      facts,
      [
        "EarningsPerShareDiluted",
        "EarningsPerShareBasic",
        "DilutedEarningsLossPerShare",
      ],
      "USD/shares",
      splits,
      true
    )
  );
  const ocf = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "NetCashProvidedByUsedInOperatingActivities",
      "CashFlowsFromUsedInOperatingActivities",
    ])
  );
  const capex = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
    ])
  );
  const divPaid = deriveAnnualAndQuarterlyFlows(
    collectFlowFacts(facts, [
      "PaymentsOfDividendsCommonStock",
      "PaymentsOfDividends",
      "DividendsCommonStockCash",
    ])
  );

  // Instant (Balance Sheet) facts
  const cashMap = collectInstantFacts(facts, [
    "CashCashEquivalentsAndShortTermInvestments",
    "CashAndCashEquivalentsAtCarryingValue",
    "CashAndCashEquivalents",
  ]);
  const ltDebtMap = collectInstantFacts(facts, [
    "LongTermDebtNoncurrent",
    "LongTermDebt",
    "LongTermDebtAndCapitalLeaseObligations",
  ]);
  const stDebtMap = collectInstantFacts(facts, [
    "ShortTermBorrowings",
    "LongTermDebtCurrent",
    "DebtCurrent",
  ]);
  const equityMap = collectInstantFacts(facts, [
    "StockholdersEquity",
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "Equity",
  ]);
  const assetsMap = collectInstantFacts(facts, ["Assets"]);
  const curAssetsMap = collectInstantFacts(facts, ["AssetsCurrent"]);
  const curLiabMap = collectInstantFacts(facts, ["LiabilitiesCurrent"]);
  const sharesMap = collectInstantFacts(
    facts,
    [
      "CommonStockSharesOutstanding",
      "EntityCommonStockSharesOutstanding",
      "WeightedAverageNumberOfDilutedSharesOutstanding",
    ],
    "shares",
    splits,
    true
  );

  // Also grab diluted average shares (flow fact in shares) for fallback
  const dilutedSharesFlows = collectFlowFacts(
    facts,
    [
      "WeightedAverageNumberOfDilutedSharesOutstanding",
      "WeightedAverageNumberOfSharesOutstandingBasic",
    ],
    "USD", // dummy won't match; collect directly below
    splits,
    false
  );
  void dilutedSharesFlows;
  const dilutedSharesByEnd = new Map<string, number>();
  const usGaap = facts["us-gaap"] ?? {};
  for (const tag of [
    "WeightedAverageNumberOfDilutedSharesOutstanding",
    "WeightedAverageNumberOfSharesOutstandingBasic",
  ]) {
    const rows = usGaap[tag]?.units?.shares ?? [];
    for (const r of rows) {
      if (r.val == null || !r.end) continue;
      const filed = r.filed ?? r.end;
      const adj = Number(r.val) * splitFactorAfter(filed, splits);
      if (!dilutedSharesByEnd.has(r.end)) {
        dilutedSharesByEnd.set(r.end, adj);
      }
    }
  }

  function buildRow(
    endDate: string,
    mode: "annual" | "quarterly"
  ): RawPeriodData {
    const pick = (d: {
      annual: Map<string, { val: number; filed: string }>;
      quarterly: Map<string, { val: number; filed: string }>;
    }) => (mode === "annual" ? d.annual.get(endDate) : d.quarterly.get(endDate));

    const revObj = pick(rev);
    const gpObj = pick(gp);
    const cogsObj = pick(cogs);
    const ebitObj = pick(ebit);
    const sgaObj = pick(sga);
    const rndObj = pick(rnd);
    const daObj = pick(da);
    const intObj = pick(intExp);
    const pretaxObj = pick(pretax);
    const taxObj = pick(tax);
    const netObj = pick(netInc);
    const epsObj = pick(eps);
    const ocfObj = pick(ocf);
    const capexObj = pick(capex);
    const divObj = pick(divPaid);

    let revenueVal = revObj?.val ?? null;
    const gpVal = gpObj?.val ?? null;
    const cogsVal = cogsObj?.val ?? null;
    if (revenueVal == null && gpVal != null && cogsVal != null) {
      revenueVal = gpVal + cogsVal;
    }
    const grossProfitVal =
      gpVal ?? (revenueVal != null && cogsVal != null ? revenueVal - cogsVal : null);

    let opIncVal = ebitObj?.val ?? null;
    if (opIncVal == null && grossProfitVal != null && sgaObj?.val != null) {
      opIncVal = grossProfitVal - sgaObj.val - (rndObj?.val ?? 0);
    }
    if (opIncVal == null && pretaxObj?.val != null) {
      opIncVal = pretaxObj.val + Math.max(0, intObj?.val ?? 0);
    }

    const daVal = daObj?.val != null ? Math.abs(daObj.val) : null;
    const ebitdaVal =
      opIncVal != null && daVal != null ? opIncVal + daVal : null;

    const ltDebt = getClosestInstant(ltDebtMap, endDate);
    const stDebt = getClosestInstant(stDebtMap, endDate);
    const totalDebt =
      ltDebt != null || stDebt != null ? (ltDebt ?? 0) + (stDebt ?? 0) : null;

    const sharesInstant = getClosestInstant(sharesMap, endDate);
    const shares = sharesInstant ?? dilutedSharesByEnd.get(endDate) ?? null;

    const filedDate =
      revObj?.filed ?? ebitObj?.filed ?? netObj?.filed ?? endDate;

    return {
      endDate,
      filedDate,
      label: mode === "annual" ? `FY${endDate.slice(0, 4)}` : quarterLabel(endDate),
      revenue: revenueVal,
      grossProfit: grossProfitVal,
      cogs: cogsVal,
      operatingIncome: opIncVal,
      sga: sgaObj?.val ?? null,
      rnd: rndObj?.val ?? null,
      da: daVal,
      ebitda: ebitdaVal,
      interestExpense: intObj?.val != null ? Math.abs(intObj.val) : null,
      pretaxIncome: pretaxObj?.val ?? null,
      taxExpense: taxObj?.val ?? null,
      netIncome: netObj?.val ?? null,
      dilutedEps: epsObj?.val ?? null,
      ocf: ocfObj?.val ?? null,
      capex: capexObj?.val != null ? Math.abs(capexObj.val) : null,
      dividendsPaid: divObj?.val != null ? Math.abs(divObj.val) : null,
      cash: getClosestInstant(cashMap, endDate),
      totalDebt,
      equity: getClosestInstant(equityMap, endDate),
      totalAssets: getClosestInstant(assetsMap, endDate),
      currentAssets: getClosestInstant(curAssetsMap, endDate),
      currentLiabilities: getClosestInstant(curLiabMap, endDate),
      shares,
    };
  }

  const annualDates = Array.from(
    new Set([...rev.annual.keys(), ...ebit.annual.keys(), ...netInc.annual.keys()])
  )
    .sort()
    .slice(-15);

  const quarterlyDates = Array.from(
    new Set([
      ...rev.quarterly.keys(),
      ...ebit.quarterly.keys(),
      ...netInc.quarterly.keys(),
    ])
  )
    .sort()
    .slice(-60);

  const annual = annualDates.map((d) => buildRow(d, "annual"));
  const quarterly = quarterlyDates.map((d) => buildRow(d, "quarterly"));

  // Build Rolling TTM from 4 consecutive quarters (only if span ~320-400 days)
  const ttm: RawPeriodData[] = [];
  for (let i = 3; i < quarterly.length; i++) {
    const win = quarterly.slice(i - 3, i + 1);
    const span = daysBetween(win[0].endDate, win[3].endDate);
    if (span < 230 || span > 320) continue; // 3 gaps between 4 quarter ends = ~270 days

    const sum4 = (getter: (r: RawPeriodData) => number | null): number | null => {
      const vals = win.map(getter);
      if (vals.some((v) => v == null)) return null;
      return (vals as number[]).reduce((a, b) => a + b, 0);
    };

    const latest = win[3];
    const ttmRev = sum4((r) => r.revenue);
    const ttmGp = sum4((r) => r.grossProfit);
    const ttmOpInc = sum4((r) => r.operatingIncome);
    const ttmDa = sum4((r) => r.da);
    const ttmNet = sum4((r) => r.netIncome);
    const ttmEps =
      sum4((r) => r.dilutedEps) ??
      (ttmNet != null && latest.shares && latest.shares > 0
        ? ttmNet / latest.shares
        : null);

    ttm.push({
      endDate: latest.endDate,
      filedDate: latest.filedDate,
      label: `${latest.label} TTM`,
      revenue: ttmRev,
      grossProfit: ttmGp,
      cogs: sum4((r) => r.cogs),
      operatingIncome: ttmOpInc,
      sga: sum4((r) => r.sga),
      rnd: sum4((r) => r.rnd),
      da: ttmDa,
      ebitda: ttmOpInc != null && ttmDa != null ? ttmOpInc + ttmDa : null,
      interestExpense: sum4((r) => r.interestExpense),
      pretaxIncome: sum4((r) => r.pretaxIncome),
      taxExpense: sum4((r) => r.taxExpense),
      netIncome: ttmNet,
      dilutedEps: ttmEps,
      ocf: sum4((r) => r.ocf),
      capex: sum4((r) => r.capex),
      dividendsPaid: sum4((r) => r.dividendsPaid),
      cash: latest.cash,
      totalDebt: latest.totalDebt,
      equity: latest.equity,
      totalAssets: latest.totalAssets,
      currentAssets: latest.currentAssets,
      currentLiabilities: latest.currentLiabilities,
      shares: latest.shares,
    });
  }

  // If quarterly TTM is sparse (e.g., 20-F foreign filer), fall back to annual as TTM
  const effectiveTtm = ttm.length >= 4 ? ttm : annual;

  return { annual, quarterly, ttm: effectiveTtm, cik };
}

async function fetchYahooFallbackPeriods(
  ticker: string
): Promise<{ annual: RawPeriodData[]; quarterly: RawPeriodData[]; ttm: RawPeriodData[] }> {
  try {
    const mod = await import("yahoo-finance2");
    const YahooFinance = mod.default as unknown as {
      new (opts?: Record<string, unknown>): {
        fundamentalsTimeSeries: (
          sym: string,
          opts: Record<string, unknown>
        ) => Promise<Array<Record<string, unknown>>>;
      };
      fundamentalsTimeSeries?: (
        sym: string,
        opts: Record<string, unknown>
      ) => Promise<Array<Record<string, unknown>>>;
    };
    const yf =
      typeof YahooFinance === "function"
        ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
        : YahooFinance;

    const tenYearsAgo = new Date();
    tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);

    const rows = await yf.fundamentalsTimeSeries!(ticker, {
      period1: tenYearsAgo.toISOString().slice(0, 10),
      type: "annual",
      module: "all",
    });

    const annual: RawPeriodData[] = [];
    for (const r of rows ?? []) {
      const dt = r.date ? new Date(String(r.date)) : null;
      if (!dt || Number.isNaN(dt.getTime())) continue;
      const endDate = dt.toISOString().slice(0, 10);
      const num = (k: string): number | null => {
        const v = r[k];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      };
      const rev = num("totalRevenue") ?? num("operatingRevenue");
      const gp = num("grossProfit");
      const opInc =
        num("operatingIncome") ??
        num("totalOperatingIncomeAsReported") ??
        num("EBIT");
      const ebitda = num("EBITDA") ?? num("normalizedEBITDA");
      const netInc =
        num("netIncomeCommonStockholders") ??
        num("netIncome") ??
        num("netIncomeContinuousOperations");
      const ocf = num("operatingCashFlow");
      const capexRaw = num("capitalExpenditure");
      const capex = capexRaw != null ? Math.abs(capexRaw) : null;
      const shares =
        num("dilutedAverageShares") ??
        num("basicAverageShares") ??
        num("ordinarySharesNumber");

      annual.push({
        endDate,
        filedDate: endDate,
        label: `FY${endDate.slice(0, 4)}`,
        revenue: rev,
        grossProfit: gp,
        cogs: num("costOfRevenue"),
        operatingIncome: opInc,
        sga: num("sellingGeneralAndAdministration"),
        rnd: num("researchAndDevelopment"),
        da: num("reconciledDepreciation"),
        ebitda,
        interestExpense:
          num("interestExpense") != null ? Math.abs(num("interestExpense")!) : null,
        pretaxIncome: num("pretaxIncome"),
        taxExpense: num("taxProvision"),
        netIncome: netInc,
        dilutedEps:
          num("dilutedEPS") ??
          (netInc != null && shares && shares > 0 ? netInc / shares : null),
        ocf,
        capex,
        dividendsPaid:
          num("cashDividendsPaid") != null ? Math.abs(num("cashDividendsPaid")!) : null,
        cash:
          num("cashCashEquivalentsAndShortTermInvestments") ??
          num("cashAndCashEquivalents"),
        totalDebt: num("totalDebt") ?? num("longTermDebt"),
        equity:
          num("stockholdersEquity") ??
          num("commonStockEquity") ??
          num("totalEquityGrossMinorityInterest"),
        totalAssets: num("totalAssets"),
        currentAssets: num("currentAssets"),
        currentLiabilities: num("currentLiabilities"),
        shares,
      });
    }

    annual.sort((a, b) => a.endDate.localeCompare(b.endDate));
    return { annual, quarterly: [], ttm: annual };
  } catch {
    return { annual: [], quarterly: [], ttm: [] };
  }
}

async function getTickerRaw(ticker: string): Promise<CachedTickerRaw> {
  const upper = ticker.toUpperCase();
  const cached = rawCache.get(upper);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached;
  }

  const { prices, splits } = await fetchYahooPricesAndSplits(upper);
  const sec = await fetchSecRawPeriods(upper, splits);
  let annual = sec.annual;
  let quarterly = sec.quarterly;
  let ttm = sec.ttm;
  let source = "SEC EDGAR XBRL + Yahoo Finance";

  if (annual.length === 0 && ttm.length === 0) {
    const fb = await fetchYahooFallbackPeriods(upper);
    annual = fb.annual;
    quarterly = fb.quarterly;
    ttm = fb.ttm;
    source = "Yahoo Finance (글로벌 재무)";
  }

  const entry: CachedTickerRaw = {
    ts: Date.now(),
    source,
    prices,
    splits,
    annual,
    quarterly,
    ttm,
  };
  rawCache.set(upper, entry);
  return entry;
}

function round2(v: number | null): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return Number(v.toFixed(2));
}

function computeMetricValues(
  period: RawPeriodData | null,
  prevYearPeriod: RawPeriodData | null,
  price: PricePoint | null,
  sma50: number | null,
  sma200: number | null
): Record<string, number | null> {
  const p = period;
  const priceClose = price?.adjClose ?? null;
  const unadjDivPrice = price?.close ?? priceClose;

  const rev = p?.revenue ?? null;
  const gp = p?.grossProfit ?? null;
  const opInc = p?.operatingIncome ?? null;
  const ebitda = p?.ebitda ?? null;
  const netInc = p?.netIncome ?? null;
  const ocf = p?.ocf ?? null;
  const capex = p?.capex ?? null;
  const fcf = ocf != null && capex != null ? ocf - capex : null;
  const cash = p?.cash ?? 0;
  const totalDebt = p?.totalDebt ?? 0;
  const hasDebt = p?.totalDebt != null;
  const netDebt = hasDebt || p?.cash != null ? totalDebt - cash : null;
  const equity = p?.equity ?? null;
  const assets = p?.totalAssets ?? null;
  const shares = p?.shares ?? null;

  const mcap =
    unadjDivPrice != null && shares != null && shares > 0
      ? unadjDivPrice * shares
      : null;
  const ev = mcap != null && netDebt != null ? mcap + netDebt : mcap;

  // Effective tax rate for NOPAT
  let effTax = 0.21;
  if (p?.pretaxIncome && p.pretaxIncome > 0 && p.taxExpense != null) {
    const r = p.taxExpense / p.pretaxIncome;
    if (r >= 0 && r <= 0.45) effTax = r;
  }

  const investedCapital =
    equity != null ? equity + totalDebt - cash : null;
  const roic =
    opInc != null && investedCapital != null && investedCapital > 0
      ? ((opInc * (1 - effTax)) / investedCapital) * 100
      : null;
  const croic =
    fcf != null && investedCapital != null && investedCapital > 0
      ? (fcf / investedCapital) * 100
      : null;

  const yoy = (
    cur: number | null | undefined,
    prev: number | null | undefined
  ): number | null => {
    if (cur == null || prev == null || Math.abs(prev) < 1e-6) return null;
    return ((cur - prev) / Math.abs(prev)) * 100;
  };

  const prevFcf =
    prevYearPeriod?.ocf != null && prevYearPeriod?.capex != null
      ? prevYearPeriod.ocf - prevYearPeriod.capex
      : null;

  return {
    price_close: round2(priceClose),
    sma_50: round2(sma50),
    sma_200: round2(sma200),
    market_cap: mcap != null ? round2(mcap / 1e6) : null,
    enterprise_value: ev != null ? round2(ev / 1e6) : null,
    pe_ttm:
      mcap != null && netInc != null && netInc > 0
        ? round2(mcap / netInc)
        : null,
    ev_ebitda:
      ev != null && ebitda != null && ebitda > 0 ? round2(ev / ebitda) : null,
    ev_ebit:
      ev != null && opInc != null && opInc > 0 ? round2(ev / opInc) : null,
    ev_revenue:
      ev != null && rev != null && rev > 0 ? round2(ev / rev) : null,
    p_fcf:
      mcap != null && fcf != null && fcf > 0 ? round2(mcap / fcf) : null,
    pb_ratio:
      mcap != null && equity != null && equity > 0 ? round2(mcap / equity) : null,
    ps_ratio:
      mcap != null && rev != null && rev > 0 ? round2(mcap / rev) : null,
    fcf_yield:
      mcap != null && mcap > 0 && fcf != null
        ? round2((fcf / mcap) * 100)
        : null,
    earnings_yield:
      mcap != null && mcap > 0 && netInc != null
        ? round2((netInc / mcap) * 100)
        : null,
    dividend_yield:
      mcap != null && mcap > 0 && p?.dividendsPaid != null
        ? round2((p.dividendsPaid / mcap) * 100)
        : null,

    roic: round2(roic),
    croic: round2(croic),
    roe:
      netInc != null && equity != null && equity > 0
        ? round2((netInc / equity) * 100)
        : null,
    roa:
      netInc != null && assets != null && assets > 0
        ? round2((netInc / assets) * 100)
        : null,
    gross_margin:
      gp != null && rev != null && rev > 0 ? round2((gp / rev) * 100) : null,
    operating_margin:
      opInc != null && rev != null && rev > 0
        ? round2((opInc / rev) * 100)
        : null,
    net_margin:
      netInc != null && rev != null && rev > 0
        ? round2((netInc / rev) * 100)
        : null,
    ebitda_margin:
      ebitda != null && rev != null && rev > 0
        ? round2((ebitda / rev) * 100)
        : null,
    fcf_margin:
      fcf != null && rev != null && rev > 0 ? round2((fcf / rev) * 100) : null,
    capex_margin:
      capex != null && rev != null && rev > 0
        ? round2((capex / rev) * 100)
        : null,
    asset_turnover:
      rev != null && assets != null && assets > 0 ? round2(rev / assets) : null,
    fcf_conversion:
      fcf != null && netInc != null && netInc > 0
        ? round2((fcf / netInc) * 100)
        : null,

    revenue: rev != null ? round2(rev / 1e6) : null,
    gross_profit: gp != null ? round2(gp / 1e6) : null,
    operating_income: opInc != null ? round2(opInc / 1e6) : null,
    ebitda: ebitda != null ? round2(ebitda / 1e6) : null,
    net_income: netInc != null ? round2(netInc / 1e6) : null,
    diluted_eps: round2(p?.dilutedEps ?? null),
    ocf: ocf != null ? round2(ocf / 1e6) : null,
    capex: capex != null ? round2(capex / 1e6) : null,
    fcf: fcf != null ? round2(fcf / 1e6) : null,
    rnd_expense: p?.rnd != null ? round2(p.rnd / 1e6) : null,
    sga_expense: p?.sga != null ? round2(p.sga / 1e6) : null,
    total_cash: p?.cash != null ? round2(p.cash / 1e6) : null,
    total_debt: hasDebt ? round2(totalDebt / 1e6) : null,
    net_debt: netDebt != null ? round2(netDebt / 1e6) : null,
    equity: equity != null ? round2(equity / 1e6) : null,
    shares_outstanding: shares != null ? round2(shares / 1e6) : null,
    dividends_paid:
      p?.dividendsPaid != null ? round2(p.dividendsPaid / 1e6) : null,

    revenue_growth_yoy: round2(yoy(rev, prevYearPeriod?.revenue)),
    operating_income_growth_yoy: round2(
      yoy(opInc, prevYearPeriod?.operatingIncome)
    ),
    eps_growth_yoy: round2(yoy(p?.dilutedEps, prevYearPeriod?.dilutedEps)),
    fcf_growth_yoy: round2(yoy(fcf, prevFcf)),

    debt_to_equity:
      hasDebt && equity != null && equity > 0
        ? round2(totalDebt / equity)
        : null,
    net_debt_to_ebitda:
      netDebt != null && ebitda != null && ebitda > 0
        ? round2(netDebt / ebitda)
        : null,
    total_debt_to_fcf:
      hasDebt && fcf != null && fcf > 0 ? round2(totalDebt / fcf) : null,
    current_ratio:
      p?.currentAssets != null &&
      p?.currentLiabilities != null &&
      p.currentLiabilities > 0
        ? round2(p.currentAssets / p.currentLiabilities)
        : null,
    cash_ratio:
      p?.cash != null && p?.currentLiabilities != null && p.currentLiabilities > 0
        ? round2(p.cash / p.currentLiabilities)
        : null,
    interest_coverage:
      opInc != null && p?.interestExpense != null && p.interestExpense > 0
        ? round2(opInc / p.interestExpense)
        : null,
  };
}

function getCutoffDate(range: ChartRange): string {
  const now = new Date();
  switch (range) {
    case "6M":
      now.setMonth(now.getMonth() - 6);
      return now.toISOString().slice(0, 10);
    case "1Y":
      now.setFullYear(now.getFullYear() - 1);
      return now.toISOString().slice(0, 10);
    case "3Y":
      now.setFullYear(now.getFullYear() - 3);
      return now.toISOString().slice(0, 10);
    case "5Y":
      now.setFullYear(now.getFullYear() - 5);
      return now.toISOString().slice(0, 10);
    case "10Y":
      now.setFullYear(now.getFullYear() - 10);
      return now.toISOString().slice(0, 10);
    case "MAX":
      return "1990-01-01";
  }
}

function findPrevYearPeriod(
  list: RawPeriodData[],
  targetEnd: string
): RawPeriodData | null {
  const targetMs = new Date(targetEnd).getTime() - 365 * 86400 * 1000;
  let best: { diff: number; row: RawPeriodData } | null = null;
  for (const r of list) {
    const diff = Math.abs(new Date(r.endDate).getTime() - targetMs);
    if (diff <= 45 * 86400 * 1000 && (!best || diff < best.diff)) {
      best = { diff, row: r };
    }
  }
  return best ? best.row : null;
}

function findPriceOnOrBefore(
  prices: PricePoint[],
  dateStr: string
): PricePoint | null {
  if (prices.length === 0) return null;
  let lo = 0;
  let hi = prices.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (prices[mid].date <= dateStr) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? prices[ans] : null;
}

export async function buildMultiMetricSeries(params: {
  tickers: string[];
  metrics: string[];
  range: ChartRange;
  frequency: ChartFrequency;
}): Promise<{
  points: Array<Record<string, string | number | null>>;
  sources: Record<string, string>;
}> {
  const tickers = Array.from(
    new Set(params.tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))
  ).slice(0, 6);
  const metrics = Array.from(new Set(params.metrics.filter(Boolean))).slice(0, 8);
  const cutoff = getCutoffDate(params.range);

  const raws = await Promise.all(tickers.map((t) => getTickerRaw(t)));
  const sources: Record<string, string> = {};
  raws.forEach((r, idx) => {
    sources[tickers[idx]] = r.source;
  });

  // Map date -> merged row
  const rowMap = new Map<string, Record<string, string | number | null>>();

  for (let tIdx = 0; tIdx < tickers.length; tIdx++) {
    const ticker = tickers[tIdx];
    const raw = raws[tIdx];

    if (params.frequency === "daily") {
      // Sample weekly for >=3Y to keep chart crisp & responsive, daily for 6M/1Y
      const prices = raw.prices;
      const step =
        params.range === "6M" || params.range === "1Y"
          ? 1
          : params.range === "3Y"
          ? 3
          : 5;

      // Precompute 50D and 200D rolling SMA
      const sma50Arr: Array<number | null> = new Array(prices.length).fill(null);
      const sma200Arr: Array<number | null> = new Array(prices.length).fill(null);
      let sum50 = 0;
      let sum200 = 0;
      for (let i = 0; i < prices.length; i++) {
        sum50 += prices[i].adjClose;
        sum200 += prices[i].adjClose;
        if (i >= 50) sum50 -= prices[i - 50].adjClose;
        if (i >= 200) sum200 -= prices[i - 200].adjClose;
        if (i >= 49) sma50Arr[i] = sum50 / 50;
        if (i >= 199) sma200Arr[i] = sum200 / 200;
      }

      // Pointer into TTM periods (sorted by endDate)
      const ttmList = raw.ttm;
      let fIdx = 0;

      for (let i = 0; i < prices.length; i++) {
        const pt = prices[i];
        if (pt.date < cutoff) continue;
        const isLast = i === prices.length - 1;
        if (!isLast && i % step !== 0) continue;

        while (fIdx + 1 < ttmList.length && ttmList[fIdx + 1].endDate <= pt.date) {
          fIdx++;
        }
        const curPeriod =
          ttmList.length > 0 && ttmList[fIdx].endDate <= pt.date
            ? ttmList[fIdx]
            : null;
        const prevPeriod = curPeriod
          ? findPrevYearPeriod(ttmList, curPeriod.endDate)
          : null;

        const computed = computeMetricValues(
          curPeriod,
          prevPeriod,
          pt,
          sma50Arr[i],
          sma200Arr[i]
        );

        let row = rowMap.get(pt.date);
        if (!row) {
          row = { date: pt.date, label: pt.date };
          rowMap.set(pt.date, row);
        }
        for (const mKey of metrics) {
          row[`${ticker}__${mKey}`] = computed[mKey] ?? null;
        }
      }
    } else {
      const list =
        params.frequency === "annual"
          ? raw.annual
          : params.frequency === "quarterly"
          ? raw.quarterly
          : raw.ttm;

      for (const period of list) {
        if (period.endDate < cutoff) continue;
        // Align multi-ticker quarterly/annual dates to calendar quarter or year for clean alignment
        const alignKey =
          params.frequency === "annual"
            ? `${period.endDate.slice(0, 4)}-12-31`
            : period.endDate.slice(0, 7); // YYYY-MM
        const displayLabel =
          params.frequency === "annual"
            ? `FY${period.endDate.slice(0, 4)}`
            : quarterLabel(period.endDate);

        const prevPeriod = findPrevYearPeriod(list, period.endDate);
        const price = findPriceOnOrBefore(raw.prices, period.endDate);
        const computed = computeMetricValues(period, prevPeriod, price, null, null);

        let row = rowMap.get(alignKey);
        if (!row) {
          row = { date: period.endDate, label: displayLabel };
          rowMap.set(alignKey, row);
        }
        for (const mKey of metrics) {
          row[`${ticker}__${mKey}`] = computed[mKey] ?? null;
        }
      }
    }
  }

  const points = Array.from(rowMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, row]) => row);

  return { points, sources };
}

export interface ValuationAnnualPoint {
  year: string;
  endDate: string;
  revenueM: number | null;
  operatingIncomeM: number | null;
  netIncomeM: number | null;
  ocfM: number | null;
  capexM: number | null;
  fcfM: number | null;
  daM: number | null;
  sharesM: number | null;
  opMarginPct: number | null;
  fcfMarginPct: number | null;
  netMarginPct: number | null;
  eps: number | null;
}

export interface ValuationBaseline {
  ticker: string;
  source: string;
  currentPrice: number | null;
  sharesM: number | null;
  marketCapM: number | null;
  ttmRevenueM: number | null;
  ttmOperatingIncomeM: number | null;
  ttmNetIncomeM: number | null;
  ttmOcfM: number | null;
  ttmCapexM: number | null;
  ttmFcfM: number | null;
  ttmDaM: number | null;
  ttmTaxRatePct: number | null;
  ttmEps: number | null;
  cashM: number | null;
  totalDebtM: number | null;
  netCashM: number | null;
  revCagr3y: number | null;
  revCagr5y: number | null;
  revCagr10y: number | null;
  fcfCagr3y: number | null;
  fcfCagr5y: number | null;
  fcfCagr10y: number | null;
  epsCagr3y: number | null;
  epsCagr5y: number | null;
  avgOpMargin5y: number | null;
  avgFcfMargin5y: number | null;
  avgNetMargin5y: number | null;
  avgShareChange3yPct: number | null;
  currentPe: number | null;
  currentEvFcf: number | null;
  annualHistory: ValuationAnnualPoint[];
}

function calcCagrPct(startVal: number | null, endVal: number | null, years: number): number | null {
  if (
    startVal == null ||
    endVal == null ||
    startVal <= 0 ||
    endVal <= 0 ||
    years <= 0
  ) {
    return null;
  }
  const cagr = (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
  return Number.isFinite(cagr) ? Number(cagr.toFixed(2)) : null;
}

function toM(v: number | null): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return Number((v / 1e6).toFixed(2));
}

export async function getTickerValuationBaseline(
  tickerRaw: string
): Promise<ValuationBaseline> {
  const ticker = tickerRaw.trim().toUpperCase();
  const raw = await getTickerRaw(ticker);

  const latestPrice =
    raw.prices.length > 0 ? raw.prices[raw.prices.length - 1].close : null;

  const annualSorted = [...raw.annual].sort((a, b) =>
    a.endDate.localeCompare(b.endDate)
  );
  const ttmSorted = [...raw.ttm].sort((a, b) =>
    a.endDate.localeCompare(b.endDate)
  );

  const latestTtm =
    ttmSorted.length > 0
      ? ttmSorted[ttmSorted.length - 1]
      : annualSorted.length > 0
      ? annualSorted[annualSorted.length - 1]
      : null;

  const annualHistory: ValuationAnnualPoint[] = annualSorted
    .slice(-11)
    .map((p) => {
      const fcf =
        p.ocf != null && p.capex != null
          ? p.ocf - Math.abs(p.capex)
          : p.ocf != null
          ? p.ocf
          : null;
      const rev = p.revenue;
      const opM =
        rev && rev > 0 && p.operatingIncome != null
          ? Number(((p.operatingIncome / rev) * 100).toFixed(2))
          : null;
      const fcfMgn =
        rev && rev > 0 && fcf != null
          ? Number(((fcf / rev) * 100).toFixed(2))
          : null;
      const netMgn =
        rev && rev > 0 && p.netIncome != null
          ? Number(((p.netIncome / rev) * 100).toFixed(2))
          : null;
      return {
        year: p.endDate.slice(0, 4),
        endDate: p.endDate,
        revenueM: toM(rev),
        operatingIncomeM: toM(p.operatingIncome),
        netIncomeM: toM(p.netIncome),
        ocfM: toM(p.ocf),
        capexM: p.capex != null ? toM(Math.abs(p.capex)) : null,
        fcfM: toM(fcf),
        daM: toM(p.da),
        sharesM: toM(p.shares),
        opMarginPct: opM,
        fcfMarginPct: fcfMgn,
        netMarginPct: netMgn,
        eps:
          p.dilutedEps != null
            ? Number(p.dilutedEps.toFixed(2))
            : p.netIncome != null && p.shares && p.shares > 0
            ? Number((p.netIncome / p.shares).toFixed(2))
            : null,
      };
    });

  const lastAnnIdx = annualHistory.length - 1;
  const pickBack = (yearsBack: number) =>
    lastAnnIdx - yearsBack >= 0 ? annualHistory[lastAnnIdx - yearsBack] : null;
  const latestAnn = lastAnnIdx >= 0 ? annualHistory[lastAnnIdx] : null;
  const ann3 = pickBack(3);
  const ann5 = pickBack(5);
  const ann10 = pickBack(Math.min(10, lastAnnIdx));
  const ann10Years =
    latestAnn && ann10 ? Math.max(1, Number(latestAnn.year) - Number(ann10.year)) : 10;

  const last5 = annualHistory.slice(-5);
  const avgNums = (arr: Array<number | null>): number | null => {
    const valid = arr.filter((x): x is number => x != null && Number.isFinite(x));
    if (valid.length === 0) return null;
    return Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2));
  };

  const ttmRevM = toM(latestTtm?.revenue ?? null);
  const ttmOpIncM = toM(latestTtm?.operatingIncome ?? null);
  const ttmNetIncM = toM(latestTtm?.netIncome ?? null);
  const ttmOcfM = toM(latestTtm?.ocf ?? null);
  const ttmCapexM =
    latestTtm?.capex != null ? toM(Math.abs(latestTtm.capex)) : null;
  const ttmFcfM =
    ttmOcfM != null && ttmCapexM != null
      ? Number((ttmOcfM - ttmCapexM).toFixed(2))
      : ttmOcfM;
  const ttmDaM = toM(latestTtm?.da ?? null);
  const sharesM = toM(latestTtm?.shares ?? null) ?? latestAnn?.sharesM ?? null;
  const cashM = toM(latestTtm?.cash ?? null);
  const totalDebtM = toM(latestTtm?.totalDebt ?? null);
  const netCashM =
    cashM != null || totalDebtM != null
      ? Number(((cashM ?? 0) - (totalDebtM ?? 0)).toFixed(2))
      : null;

  let ttmTaxRatePct: number | null = null;
  if (
    latestTtm?.pretaxIncome &&
    latestTtm.pretaxIncome > 0 &&
    latestTtm.taxExpense != null
  ) {
    const rate = (latestTtm.taxExpense / latestTtm.pretaxIncome) * 100;
    if (rate >= 0 && rate <= 50) {
      ttmTaxRatePct = Number(rate.toFixed(1));
    }
  }

  const marketCapM =
    latestPrice != null && sharesM != null && sharesM > 0
      ? Number((latestPrice * sharesM).toFixed(2))
      : null;
  const ttmEps =
    latestTtm?.dilutedEps != null
      ? Number(latestTtm.dilutedEps.toFixed(2))
      : ttmNetIncM != null && sharesM && sharesM > 0
      ? Number((ttmNetIncM / sharesM).toFixed(2))
      : null;

  const currentPe =
    latestPrice != null && ttmEps != null && ttmEps > 0
      ? Number((latestPrice / ttmEps).toFixed(2))
      : null;
  const evM =
    marketCapM != null ? marketCapM - (netCashM ?? 0) : null;
  const currentEvFcf =
    evM != null && ttmFcfM != null && ttmFcfM > 0
      ? Number((evM / ttmFcfM).toFixed(2))
      : null;

  const shareCagr3y = calcCagrPct(ann3?.sharesM ?? null, latestAnn?.sharesM ?? null, 3);

  return {
    ticker,
    source: raw.source,
    currentPrice: latestPrice != null ? Number(latestPrice.toFixed(2)) : null,
    sharesM,
    marketCapM,
    ttmRevenueM: ttmRevM,
    ttmOperatingIncomeM: ttmOpIncM,
    ttmNetIncomeM: ttmNetIncM,
    ttmOcfM,
    ttmCapexM,
    ttmFcfM,
    ttmDaM,
    ttmTaxRatePct: ttmTaxRatePct ?? 21,
    ttmEps,
    cashM,
    totalDebtM,
    netCashM,
    revCagr3y: calcCagrPct(ann3?.revenueM ?? null, latestAnn?.revenueM ?? null, 3),
    revCagr5y: calcCagrPct(ann5?.revenueM ?? null, latestAnn?.revenueM ?? null, 5),
    revCagr10y:
      ann10 && ann10Years >= 6
        ? calcCagrPct(ann10.revenueM, latestAnn?.revenueM ?? null, ann10Years)
        : null,
    fcfCagr3y: calcCagrPct(ann3?.fcfM ?? null, latestAnn?.fcfM ?? null, 3),
    fcfCagr5y: calcCagrPct(ann5?.fcfM ?? null, latestAnn?.fcfM ?? null, 5),
    fcfCagr10y:
      ann10 && ann10Years >= 6
        ? calcCagrPct(ann10.fcfM, latestAnn?.fcfM ?? null, ann10Years)
        : null,
    epsCagr3y: calcCagrPct(ann3?.eps ?? null, latestAnn?.eps ?? null, 3),
    epsCagr5y: calcCagrPct(ann5?.eps ?? null, latestAnn?.eps ?? null, 5),
    avgOpMargin5y: avgNums(last5.map((x) => x.opMarginPct)),
    avgFcfMargin5y: avgNums(last5.map((x) => x.fcfMarginPct)),
    avgNetMargin5y: avgNums(last5.map((x) => x.netMarginPct)),
    avgShareChange3yPct: shareCagr3y,
    currentPe,
    currentEvFcf,
    annualHistory,
  };
}
