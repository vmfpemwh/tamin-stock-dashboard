import { NextResponse } from "next/server";
import { FiveYearMetricPoint } from "@/lib/types";
import { getSecCik, getSecUserAgent } from "@/lib/sec";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

const SEC_UA = getSecUserAgent();

interface XbrlFact {
  form?: string;
  fy?: number;
  fp?: string;
  val?: number;
  start?: string;
  end?: string;
  filed?: string;
}

function extractAnnualByYear(
  factsRoot: Record<
    string,
    Record<string, { units?: Record<string, XbrlFact[]> }>
  >,
  tags: string[],
  unit: "USD" | "USD/shares" = "USD",
  isFlow = true
): Map<string, number> {
  const usGaap = factsRoot["us-gaap"] ?? {};
  const ifrs = factsRoot["ifrs-full"] ?? {};
  const merged: Map<string, { val: number; filed: string; priority: number }> =
    new Map();

  tags.forEach((tag, tagIdx) => {
    const node = usGaap[tag] ?? ifrs[tag];
    if (!node?.units) return;
    const rows = node.units[unit] ?? [];
    for (const r of rows) {
      if (r.val == null || !r.end) continue;
      if (r.form !== "10-K" && r.form !== "20-F") continue;
      if (isFlow && r.start) {
        const days =
          (new Date(r.end).getTime() - new Date(r.start).getTime()) /
          (1000 * 3600 * 24);
        if (days < 300 || days > 400) continue;
      }
      const year = r.end.slice(0, 4);
      const prev = merged.get(year);
      const filed = r.filed ?? "";
      if (
        !prev ||
        tagIdx < prev.priority ||
        (tagIdx === prev.priority && filed > prev.filed)
      ) {
        merged.set(year, { val: Number(r.val), filed, priority: tagIdx });
      }
    }
  });

  const out = new Map<string, number>();
  for (const [y, info] of merged.entries()) {
    out.set(y, info.val);
  }
  return out;
}

async function fetchSecFiveYear(ticker: string): Promise<{
  cik: string | null;
  history: FiveYearMetricPoint[];
}> {
  const cik = await getSecCik(ticker);
  if (!cik) return { cik: null, history: [] };

  const res = await fetch(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
    {
      headers: { "User-Agent": SEC_UA },
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!res.ok) return { cik, history: [] };

  const json = await res.json();
  const facts = json.facts ?? {};

  const revMap = extractAnnualByYear(
    facts,
    [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "Revenue",
    ],
    "USD",
    true
  );
  const grossProfitMap = extractAnnualByYear(facts, ["GrossProfit"], "USD", true);
  const cogsMap = extractAnnualByYear(
    facts,
    ["CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfRevenue"],
    "USD",
    true
  );
  const sgaMap = extractAnnualByYear(
    facts,
    ["SellingGeneralAndAdministrativeExpense", "OperatingExpenses"],
    "USD",
    true
  );
  const rndMap = extractAnnualByYear(
    facts,
    ["ResearchAndDevelopmentExpense"],
    "USD",
    true
  );
  const ebitMap = extractAnnualByYear(
    facts,
    ["OperatingIncomeLoss", "ProfitLossFromOperatingActivities"],
    "USD",
    true
  );
  const intExpMap = extractAnnualByYear(
    facts,
    ["InterestExpense", "InterestExpenseDebt", "InterestIncomeExpenseNet"],
    "USD",
    true
  );
  const epsMap = extractAnnualByYear(
    facts,
    [
      "EarningsPerShareDiluted",
      "EarningsPerShareBasic",
      "DilutedEarningsLossPerShare",
    ],
    "USD/shares",
    true
  );
  const ocfMap = extractAnnualByYear(
    facts,
    [
      "NetCashProvidedByUsedInOperatingActivities",
      "CashFlowsFromUsedInOperatingActivities",
    ],
    "USD",
    true
  );
  const capexMap = extractAnnualByYear(
    facts,
    [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
    ],
    "USD",
    true
  );
  const pretaxMap = extractAnnualByYear(
    facts,
    [
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    ],
    "USD",
    true
  );
  const taxMap = extractAnnualByYear(facts, ["IncomeTaxExpenseBenefit"], "USD", true);
  const equityMap = extractAnnualByYear(
    facts,
    [
      "StockholdersEquity",
      "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
      "Equity",
    ],
    "USD",
    false
  );
  const ltDebtMap = extractAnnualByYear(
    facts,
    [
      "LongTermDebtNoncurrent",
      "LongTermDebt",
      "LongTermDebtAndCapitalLeaseObligations",
      "OperatingLeaseLiabilityNoncurrent",
    ],
    "USD",
    false
  );
  const stDebtMap = extractAnnualByYear(
    facts,
    ["ShortTermBorrowings", "LongTermDebtCurrent", "DebtCurrent"],
    "USD",
    false
  );
  const cashMap = extractAnnualByYear(
    facts,
    [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsAndShortTermInvestments",
      "CashAndCashEquivalents",
    ],
    "USD",
    false
  );

  const allYears = Array.from(
    new Set([
      ...revMap.keys(),
      ...grossProfitMap.keys(),
      ...ebitMap.keys(),
      ...epsMap.keys(),
      ...ocfMap.keys(),
    ])
  )
    .sort()
    .slice(-5);

  const history: FiveYearMetricPoint[] = allYears.map((y) => {
    let rev = revMap.get(y) ?? null;
    const gp = grossProfitMap.get(y) ?? null;
    const cogs = cogsMap.get(y) ?? null;
    if (rev == null && gp != null && cogs != null) {
      rev = gp + cogs;
    }

    // Operating Income with 3-tier fallback (fixes BBW and similar retail filers)
    let ebit = ebitMap.get(y) ?? null;
    if (ebit == null && gp != null && sgaMap.has(y)) {
      const sga = sgaMap.get(y) ?? 0;
      const rnd = rndMap.get(y) ?? 0;
      ebit = gp - sga - rnd;
    }
    const pretax = pretaxMap.get(y) ?? null;
    if (ebit == null && pretax != null) {
      const intExp = intExpMap.get(y) ?? 0;
      ebit = pretax + (intExp > 0 ? intExp : 0);
    }

    const eps = epsMap.get(y) ?? null;
    const ocf = ocfMap.get(y) ?? null;
    const capex = capexMap.get(y) ?? null;
    const eq = equityMap.get(y) ?? null;
    const totalDebt = (ltDebtMap.get(y) ?? 0) + (stDebtMap.get(y) ?? 0);
    const cash = cashMap.get(y) ?? 0;

    let effTax = 0.21;
    const tax = taxMap.get(y);
    if (pretax && pretax > 0 && tax != null) {
      const r = tax / pretax;
      if (r >= 0 && r <= 0.45) effTax = r;
    }

    let roic: number | null = null;
    if (ebit != null && eq != null) {
      const ic = eq + totalDebt - cash;
      if (ic > 0) roic = Number((((ebit * (1 - effTax)) / ic) * 100).toFixed(2));
    }

    const opMargin =
      ebit != null && rev && rev > 0
        ? Number(((ebit / rev) * 100).toFixed(2))
        : null;
    const fcf = ocf != null && capex != null ? ocf - Math.abs(capex) : null;
    const dte =
      eq != null && eq > 0 ? Number((totalDebt / eq).toFixed(2)) : null;

    return {
      year: y,
      roic,
      operating_margin: opMargin,
      revenue_m: rev != null ? Number((rev / 1e6).toFixed(1)) : null,
      eps: eps != null ? Number(eps.toFixed(2)) : null,
      operating_income_m: ebit != null ? Number((ebit / 1e6).toFixed(1)) : null,
      fcf_m: fcf != null ? Number((fcf / 1e6).toFixed(1)) : null,
      debt_to_equity: dte,
    };
  });

  return { cik, history };
}

async function fetchYahooFiveYearFallback(
  ticker: string
): Promise<FiveYearMetricPoint[]> {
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

    const sixYearsAgo = new Date();
    sixYearsAgo.setFullYear(sixYearsAgo.getFullYear() - 6);

    const rows = await yf.fundamentalsTimeSeries!(ticker, {
      period1: sixYearsAgo.toISOString().slice(0, 10),
      type: "annual",
      module: "all",
    });

    if (!Array.isArray(rows) || rows.length === 0) return [];

    const byYear = new Map<string, FiveYearMetricPoint>();
    for (const r of rows) {
      const dt = r.date ? new Date(String(r.date)) : null;
      if (!dt || Number.isNaN(dt.getTime())) continue;
      const year = String(dt.getUTCFullYear());

      const num = (k: string): number | null => {
        const v = r[k];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      };

      const rev = num("totalRevenue") ?? num("operatingRevenue");
      const ebit = num("operatingIncome") ?? num("totalOperatingIncomeAsReported") ?? num("EBIT");
      const netInc =
        num("netIncomeCommonStockholders") ??
        num("netIncome") ??
        num("netIncomeContinuousOperations");
      const shares = num("dilutedAverageShares") ?? num("basicAverageShares") ?? num("ordinarySharesNumber");
      const eps =
        num("dilutedEPS") ??
        num("basicEPS") ??
        (netInc != null && shares && shares > 0 ? netInc / shares : null);
      const fcf =
        num("freeCashFlow") ??
        (num("operatingCashFlow") != null && num("capitalExpenditure") != null
          ? num("operatingCashFlow")! - Math.abs(num("capitalExpenditure")!)
          : null);
      const eq =
        num("stockholdersEquity") ?? num("commonStockEquity") ?? num("totalEquityGrossMinorityInterest");
      const debt = num("totalDebt") ?? num("longTermDebt") ?? 0;
      const cash =
        num("cashAndCashEquivalents") ??
        num("cashCashEquivalentsAndShortTermInvestments") ??
        0;
      const pretax = num("pretaxIncome");
      const tax = num("taxProvision");

      let effTax = 0.21;
      if (pretax && pretax > 0 && tax != null) {
        const ratio = tax / pretax;
        if (ratio >= 0 && ratio <= 0.45) effTax = ratio;
      }

      const investedCap =
        num("investedCapital") ??
        (eq != null ? eq + debt - cash : null);

      const roic =
        ebit != null && investedCap && investedCap > 0
          ? Number((((ebit * (1 - effTax)) / investedCap) * 100).toFixed(2))
          : null;
      const opMargin =
        ebit != null && rev && rev > 0
          ? Number(((ebit / rev) * 100).toFixed(2))
          : null;
      const dte = eq != null && eq > 0 ? Number((debt / eq).toFixed(2)) : null;

      byYear.set(year, {
        year,
        roic,
        operating_margin: opMargin,
        revenue_m: rev != null ? Number((rev / 1e6).toFixed(1)) : null,
        eps: eps != null ? Number(eps.toFixed(2)) : null,
        operating_income_m: ebit != null ? Number((ebit / 1e6).toFixed(1)) : null,
        fcf_m: fcf != null ? Number((fcf / 1e6).toFixed(1)) : null,
        debt_to_equity: dte,
      });
    }

    return Array.from(byYear.values())
      .sort((a, b) => a.year.localeCompare(b.year))
      .slice(-5);
  } catch {
    return [];
  }
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();

  try {
    const sec = await fetchSecFiveYear(upper);
    let history = sec.history;
    let sourceLabel = "SEC EDGAR 10-K";

    // Check if SEC had missing fields (or no SEC CIK for international stocks) -> merge Yahoo Finance global data
    const hasMissingCore =
      history.length === 0 ||
      history.some(
        (h) =>
          h.roic == null ||
          h.operating_income_m == null ||
          h.revenue_m == null ||
          h.fcf_m == null
      );

    if (hasMissingCore) {
      const yfHistory = await fetchYahooFiveYearFallback(upper);
      if (history.length === 0 && yfHistory.length > 0) {
        history = yfHistory;
        sourceLabel = "Yahoo Finance (글로벌 재무제표)";
      } else if (yfHistory.length > 0) {
        const yfByYear = new Map(yfHistory.map((x) => [x.year, x]));
        history = history.map((h) => {
          const fb = yfByYear.get(h.year);
          if (!fb) return h;
          return {
            year: h.year,
            roic: h.roic ?? fb.roic,
            operating_margin: h.operating_margin ?? fb.operating_margin,
            revenue_m: h.revenue_m ?? fb.revenue_m,
            eps: h.eps ?? fb.eps,
            operating_income_m: h.operating_income_m ?? fb.operating_income_m,
            fcf_m: h.fcf_m ?? fb.fcf_m,
            debt_to_equity: h.debt_to_equity ?? fb.debt_to_equity,
          };
        });
        sourceLabel = "SEC EDGAR + Yahoo Finance 보완";
      }
    }

    // Cache into Supabase
    if (isSupabaseServerConfigured() && history.length > 0) {
      try {
        const sb = await createSupabaseServerClient();
        const { data: st } = await sb
          .from("stocks")
          .select("id")
          .eq("ticker", upper)
          .maybeSingle();
        if (st?.id) {
          const latest = history[history.length - 1];
          const today = new Date().toISOString().slice(0, 10);
          const { data: existingSnap } = await sb
            .from("financial_snapshots")
            .select("price, change_pct, market_cap, fcf_yield, forward_pe, trailing_pe, ev_ebit, high_52w, low_52w")
            .eq("stock_id", st.id)
            .order("as_of_date", { ascending: false })
            .limit(1)
            .maybeSingle();

          await sb.from("financial_snapshots").upsert(
            {
              stock_id: st.id,
              as_of_date: today,
              price: existingSnap?.price ?? null,
              change_pct: existingSnap?.change_pct ?? null,
              market_cap: existingSnap?.market_cap ?? null,
              fcf_yield: existingSnap?.fcf_yield ?? null,
              forward_pe: existingSnap?.forward_pe ?? null,
              trailing_pe: existingSnap?.trailing_pe ?? null,
              ev_ebit: existingSnap?.ev_ebit ?? null,
              high_52w: existingSnap?.high_52w ?? null,
              low_52w: existingSnap?.low_52w ?? null,
              roic: latest.roic,
              operating_margin: latest.operating_margin,
              history_json: history,
              data_source: sourceLabel,
            },
            { onConflict: "stock_id,as_of_date" }
          );
        }
      } catch {
        // non-fatal
      }
    }

    return NextResponse.json({
      ticker: upper,
      cik: sec.cik,
      source: sourceLabel,
      history,
      note:
        history.length === 0
          ? "SEC EDGAR와 Yahoo Finance 모두에서 5년 연간 재무제표를 찾지 못했습니다. (상장폐지·티커 변경·OTC 심볼 확인 필요)"
          : undefined,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ticker: upper,
        history: [],
        note: err instanceof Error ? err.message : "재무 히스토리 조회 실패",
      },
      { status: 200 }
    );
  }
}
