export type MetricUnit = "price" | "pct" | "usd_m" | "multiple" | "eps" | "shares_m";

export type ChartCategory =
  | "인기"
  | "밸류에이션"
  | "수익성 · 효율"
  | "재무제표"
  | "성장률"
  | "재무건전성 · 리스크"
  | "배당 · 기술적";

export interface ChartMetricDef {
  key: string;
  label: string;
  shortLabel: string;
  category: ChartCategory;
  popular?: boolean;
  unit: MetricUnit;
  defaultChartType: "line" | "bar";
  priceDependent?: boolean;
  description: string;
}

export const CHART_SERIES_COLORS = [
  "#3b82f6", // blue
  "#10b981", // emerald
  "#84cc16", // lime / olive
  "#f97316", // orange
  "#a855f7", // purple
  "#ec4899", // pink
  "#06b6d4", // cyan
  "#eab308", // yellow
  "#ef4444", // red
  "#6366f1", // indigo
];

export const CHART_CATEGORIES: ChartCategory[] = [
  "인기",
  "밸류에이션",
  "수익성 · 효율",
  "재무제표",
  "성장률",
  "재무건전성 · 리스크",
  "배당 · 기술적",
];

export const CHART_METRICS: ChartMetricDef[] = [
  // Price & Popular
  {
    key: "price_close",
    label: "Price Close (수정주가)",
    shortLabel: "주가($)",
    category: "밸류에이션",
    popular: true,
    unit: "price",
    defaultChartType: "line",
    priceDependent: true,
    description: "분할·배당 조정 수정 종가 (USD)",
  },
  {
    key: "roic",
    label: "Return on Invested Capital (ROIC)",
    shortLabel: "ROIC(%)",
    category: "수익성 · 효율",
    popular: true,
    unit: "pct",
    defaultChartType: "line",
    description: "세후영업이익(NOPAT) ÷ 투하자본(총부채+자본-현금)",
  },
  {
    key: "operating_margin",
    label: "Operating Income Margin (영업이익률)",
    shortLabel: "영업이익률(%)",
    category: "수익성 · 효율",
    popular: true,
    unit: "pct",
    defaultChartType: "line",
    description: "영업이익 ÷ 매출액 (TTM/연간/분기)",
  },
  {
    key: "fcf_yield",
    label: "Free Cash Flow Yield (FCF 수익률)",
    shortLabel: "FCF Yield(%)",
    category: "밸류에이션",
    popular: true,
    unit: "pct",
    defaultChartType: "line",
    priceDependent: true,
    description: "TTM 잉여현금흐름(FCF) ÷ 시가총액",
  },
  {
    key: "revenue",
    label: "Revenue (매출액)",
    shortLabel: "매출($M)",
    category: "재무제표",
    popular: true,
    unit: "usd_m",
    defaultChartType: "bar",
    description: "총 매출액 ($M)",
  },
  {
    key: "diluted_eps",
    label: "Diluted EPS (희석 주당순이익)",
    shortLabel: "EPS($)",
    category: "재무제표",
    popular: true,
    unit: "eps",
    defaultChartType: "line",
    description: "분할 반영 희석 EPS ($)",
  },
  {
    key: "fcf",
    label: "Free Cash Flow (잉여현금흐름)",
    shortLabel: "FCF($M)",
    category: "재무제표",
    popular: true,
    unit: "usd_m",
    defaultChartType: "bar",
    description: "영업현금흐름 - 설비투자(CapEx) ($M)",
  },
  {
    key: "pe_ttm",
    label: "P/E Ratio (주가수익비율)",
    shortLabel: "P/E(x)",
    category: "밸류에이션",
    popular: true,
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "시가총액 ÷ TTM 순이익",
  },
  {
    key: "ev_ebitda",
    label: "EV / EBITDA",
    shortLabel: "EV/EBITDA(x)",
    category: "밸류에이션",
    popular: true,
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "기업가치(EV) ÷ TTM EBITDA",
  },
  {
    key: "capex",
    label: "Capital Expenditures (설비투자 CapEx)",
    shortLabel: "CapEx($M)",
    category: "재무제표",
    popular: true,
    unit: "usd_m",
    defaultChartType: "bar",
    description: "유형자산 취득 현금지출 ($M, 양수 표시)",
  },

  // Valuation
  {
    key: "market_cap",
    label: "Market Cap (시가총액)",
    shortLabel: "시총($M)",
    category: "밸류에이션",
    unit: "usd_m",
    defaultChartType: "line",
    priceDependent: true,
    description: "주가 × 발행주식수 ($M)",
  },
  {
    key: "enterprise_value",
    label: "Enterprise Value (기업가치 EV)",
    shortLabel: "EV($M)",
    category: "밸류에이션",
    unit: "usd_m",
    defaultChartType: "line",
    priceDependent: true,
    description: "시가총액 + 총부채 - 현금성자산 ($M)",
  },
  {
    key: "ev_ebit",
    label: "EV / EBIT",
    shortLabel: "EV/EBIT(x)",
    category: "밸류에이션",
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "기업가치(EV) ÷ TTM 영업이익",
  },
  {
    key: "ev_revenue",
    label: "EV / Revenue",
    shortLabel: "EV/매출(x)",
    category: "밸류에이션",
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "기업가치(EV) ÷ TTM 매출액",
  },
  {
    key: "p_fcf",
    label: "Price / Free Cash Flow (P/FCF)",
    shortLabel: "P/FCF(x)",
    category: "밸류에이션",
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "시가총액 ÷ TTM FCF",
  },
  {
    key: "pb_ratio",
    label: "Price / Book (P/B)",
    shortLabel: "P/B(x)",
    category: "밸류에이션",
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "시가총액 ÷ 자기자본",
  },
  {
    key: "ps_ratio",
    label: "Price / Sales (P/S)",
    shortLabel: "P/S(x)",
    category: "밸류에이션",
    unit: "multiple",
    defaultChartType: "line",
    priceDependent: true,
    description: "시가총액 ÷ TTM 매출액",
  },
  {
    key: "earnings_yield",
    label: "Earnings Yield (이익수익률)",
    shortLabel: "이익수익률(%)",
    category: "밸류에이션",
    unit: "pct",
    defaultChartType: "line",
    priceDependent: true,
    description: "TTM 순이익 ÷ 시가총액 (1 / P/E)",
  },

  // Profitability & Efficiency
  {
    key: "gross_margin",
    label: "Gross Profit Margin (매출총이익률)",
    shortLabel: "매출총이익률(%)",
    category: "수익성 · 효율",
    popular: true,
    unit: "pct",
    defaultChartType: "line",
    description: "매출총이익 ÷ 매출액",
  },
  {
    key: "net_margin",
    label: "Net Profit Margin (순이익률)",
    shortLabel: "순이익률(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "순이익 ÷ 매출액",
  },
  {
    key: "ebitda_margin",
    label: "EBITDA Margin",
    shortLabel: "EBITDA마진(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "EBITDA ÷ 매출액",
  },
  {
    key: "fcf_margin",
    label: "Free Cash Flow Margin (FCF 마진)",
    shortLabel: "FCF마진(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "FCF ÷ 매출액",
  },
  {
    key: "capex_margin",
    label: "CapEx / Revenue (설비투자 비율)",
    shortLabel: "CapEx비율(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "설비투자(CapEx) ÷ 매출액",
  },
  {
    key: "roe",
    label: "Return on Equity (ROE)",
    shortLabel: "ROE(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "순이익 ÷ 자기자본",
  },
  {
    key: "roa",
    label: "Return on Assets (ROA)",
    shortLabel: "ROA(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "순이익 ÷ 총자산",
  },
  {
    key: "croic",
    label: "Cash ROIC (CROIC)",
    shortLabel: "CROIC(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "FCF ÷ 투하자본",
  },
  {
    key: "asset_turnover",
    label: "Asset Turnover (총자산회전율)",
    shortLabel: "자산회전율(x)",
    category: "수익성 · 효율",
    unit: "multiple",
    defaultChartType: "line",
    description: "매출액 ÷ 총자산",
  },
  {
    key: "fcf_conversion",
    label: "FCF / Net Income (현금전환율)",
    shortLabel: "FCF전환율(%)",
    category: "수익성 · 효율",
    unit: "pct",
    defaultChartType: "line",
    description: "FCF ÷ 순이익",
  },

  // Financials
  {
    key: "gross_profit",
    label: "Gross Profit (매출총이익)",
    shortLabel: "매출총이익($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "매출총이익 ($M)",
  },
  {
    key: "operating_income",
    label: "Operating Income (영업이익)",
    shortLabel: "영업이익($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "영업이익 EBIT ($M)",
  },
  {
    key: "ebitda",
    label: "EBITDA",
    shortLabel: "EBITDA($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "영업이익 + 감가상각비 ($M)",
  },
  {
    key: "net_income",
    label: "Net Income (순이익)",
    shortLabel: "순이익($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "지배주주 귀속 순이익 ($M)",
  },
  {
    key: "ocf",
    label: "Operating Cash Flow (영업현금흐름)",
    shortLabel: "영업CF($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "영업활동 현금흐름 ($M)",
  },
  {
    key: "rnd_expense",
    label: "R&D Expense (연구개발비)",
    shortLabel: "R&D($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "연구개발비 지출 ($M)",
  },
  {
    key: "sga_expense",
    label: "SG&A Expense (판관비)",
    shortLabel: "판관비($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "판매비와 관리비 ($M)",
  },
  {
    key: "total_cash",
    label: "Cash & Short-Term Inv (현금성자산)",
    shortLabel: "현금($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "line",
    description: "현금 및 단기투자자산 ($M)",
  },
  {
    key: "total_debt",
    label: "Total Debt (총부채·차입금)",
    shortLabel: "총부채($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "line",
    description: "단기 + 장기 차입금 ($M)",
  },
  {
    key: "net_debt",
    label: "Net Debt (순부채)",
    shortLabel: "순부채($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "line",
    description: "총부채 - 현금성자산 ($M)",
  },
  {
    key: "equity",
    label: "Stockholders Equity (자기자본)",
    shortLabel: "자본($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "line",
    description: "주주지분 총계 ($M)",
  },
  {
    key: "shares_outstanding",
    label: "Shares Outstanding (발행주식수)",
    shortLabel: "주식수(M)",
    category: "재무제표",
    unit: "shares_m",
    defaultChartType: "line",
    description: "분할 반영 희석/보통 주식수 (백만주)",
  },
  {
    key: "dividends_paid",
    label: "Dividends Paid (배당금 총액)",
    shortLabel: "배당금($M)",
    category: "재무제표",
    unit: "usd_m",
    defaultChartType: "bar",
    description: "현금배당 지급 총액 ($M)",
  },

  // Growth
  {
    key: "revenue_growth_yoy",
    label: "Revenue Growth YoY (매출 성장률)",
    shortLabel: "매출성장(%)",
    category: "성장률",
    unit: "pct",
    defaultChartType: "bar",
    description: "전년 동기 대비 매출 증가율",
  },
  {
    key: "operating_income_growth_yoy",
    label: "Operating Income Growth YoY (영업이익 성장률)",
    shortLabel: "영업이익성장(%)",
    category: "성장률",
    unit: "pct",
    defaultChartType: "bar",
    description: "전년 동기 대비 영업이익 증가율",
  },
  {
    key: "eps_growth_yoy",
    label: "Diluted EPS Growth YoY (EPS 성장률)",
    shortLabel: "EPS성장(%)",
    category: "성장률",
    unit: "pct",
    defaultChartType: "bar",
    description: "전년 동기 대비 희석 EPS 증가율",
  },
  {
    key: "fcf_growth_yoy",
    label: "FCF Growth YoY (FCF 성장률)",
    shortLabel: "FCF성장(%)",
    category: "성장률",
    unit: "pct",
    defaultChartType: "bar",
    description: "전년 동기 대비 FCF 증가율",
  },

  // Risk & Health
  {
    key: "debt_to_equity",
    label: "Debt / Equity (부채비율)",
    shortLabel: "D/E(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "총차입금 ÷ 자기자본",
  },
  {
    key: "net_debt_to_ebitda",
    label: "Net Debt / EBITDA",
    shortLabel: "순부채/EBITDA(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "순부채 ÷ TTM EBITDA",
  },
  {
    key: "total_debt_to_fcf",
    label: "Total Debt / FCF",
    shortLabel: "부채/FCF(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "총부채 ÷ TTM FCF",
  },
  {
    key: "current_ratio",
    label: "Current Ratio (유동비율)",
    shortLabel: "유동비율(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "유동자산 ÷ 유동부채",
  },
  {
    key: "cash_ratio",
    label: "Cash Ratio (현금비율)",
    shortLabel: "현금비율(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "현금성자산 ÷ 유동부채",
  },
  {
    key: "interest_coverage",
    label: "Interest Coverage (이자보상배율)",
    shortLabel: "이자보상(x)",
    category: "재무건전성 · 리스크",
    unit: "multiple",
    defaultChartType: "line",
    description: "영업이익 ÷ 이자비용",
  },

  // Dividends & Technical
  {
    key: "dividend_yield",
    label: "Dividend Yield (배당수익률)",
    shortLabel: "배당률(%)",
    category: "배당 · 기술적",
    unit: "pct",
    defaultChartType: "line",
    priceDependent: true,
    description: "TTM 배당총액 ÷ 시가총액",
  },
  {
    key: "sma_50",
    label: "50-Day Moving Avg (50일 이동평균)",
    shortLabel: "50MA($)",
    category: "배당 · 기술적",
    unit: "price",
    defaultChartType: "line",
    priceDependent: true,
    description: "50거래일 단순 이동평균선 ($)",
  },
  {
    key: "sma_200",
    label: "200-Day Moving Avg (200일 이동평균)",
    shortLabel: "200MA($)",
    category: "배당 · 기술적",
    unit: "price",
    defaultChartType: "line",
    priceDependent: true,
    description: "200거래일 단순 이동평균선 ($)",
  },
];

export const CHART_METRIC_MAP = new Map<string, ChartMetricDef>(
  CHART_METRICS.map((m) => [m.key, m])
);

export function formatChartValue(
  val: number | null | undefined,
  unit: MetricUnit | "indexed_pct"
): string {
  if (val == null || !Number.isFinite(val)) return "-";
  if (unit === "indexed_pct") {
    const sign = val >= 0 ? "+" : "";
    return `${sign}${val.toFixed(1)}%`;
  }
  switch (unit) {
    case "price":
      return `$${val.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    case "eps":
      return `$${val.toFixed(2)}`;
    case "pct":
      return `${val.toFixed(1)}%`;
    case "multiple":
      return `${val.toFixed(2)}x`;
    case "shares_m":
      if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(2)}B`;
      return `${val.toFixed(1)}M`;
    case "usd_m": {
      const abs = Math.abs(val);
      const sign = val < 0 ? "-" : "";
      if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}T`;
      if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}B`;
      return `${sign}$${abs.toFixed(1)}M`;
    }
  }
}

export function formatAxisTick(
  val: number,
  unit: MetricUnit | "indexed_pct"
): string {
  if (!Number.isFinite(val)) return "";
  if (unit === "indexed_pct") return `${val >= 0 ? "+" : ""}${Math.round(val)}%`;
  switch (unit) {
    case "price":
      return `$${Math.round(val).toLocaleString("en-US")}`;
    case "eps":
      return `$${val.toFixed(1)}`;
    case "pct":
      return `${val.toFixed(0)}%`;
    case "multiple":
      return `${val.toFixed(1)}x`;
    case "shares_m":
      return Math.abs(val) >= 1000
        ? `${(val / 1000).toFixed(1)}B`
        : `${Math.round(val)}M`;
    case "usd_m": {
      const abs = Math.abs(val);
      const sign = val < 0 ? "-" : "";
      if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}T`;
      if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}B`;
      return `${sign}$${Math.round(abs)}M`;
    }
  }
}
