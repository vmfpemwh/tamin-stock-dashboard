export type ScreenerUnit = "usd" | "usd_m" | "pct" | "multiple" | "score" | "shares_m";

export type ScreenerCategory =
  | "인기"
  | "밸류에이션"
  | "수익성 · 효율"
  | "성장률"
  | "재무제표"
  | "재무건전성 · 리스크"
  | "주가 · 모멘텀";

export type FilterOperator = ">" | ">=" | "<" | "<=" | "=" | "!=" | "between";

export interface ScreenerMetricDef {
  key: string;
  label: string;
  shortLabel: string;
  category: ScreenerCategory;
  popular?: boolean;
  unit: ScreenerUnit;
  defaultOp: FilterOperator;
  defaultValue: number;
  description: string;
}

export interface ScreenerFilter {
  metric: string;
  op: FilterOperator;
  value: number;
  value2?: number | null;
}

export interface ScreenerConfig {
  matchMode: "all" | "any";
  sectors: string[];
  exchanges: string[];
  filters: ScreenerFilter[];
  activeView: string;
  sortBy: string;
  sortDir: "asc" | "desc";
}

export const SCREENER_CATEGORIES: ScreenerCategory[] = [
  "인기",
  "밸류에이션",
  "수익성 · 효율",
  "성장률",
  "재무제표",
  "재무건전성 · 리스크",
  "주가 · 모멘텀",
];

export const SCREENER_OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: ">", label: ">" },
  { value: ">=", label: "≥" },
  { value: "<", label: "<" },
  { value: "<=", label: "≤" },
  { value: "=", label: "=" },
  { value: "!=", label: "≠" },
  { value: "between", label: "사이 (between)" },
];

export const SCREENER_METRICS: ScreenerMetricDef[] = [
  // Valuation
  { key: "market_cap_m", label: "Market Cap (시가총액, $M)", shortLabel: "시총", category: "밸류에이션", popular: true, unit: "usd_m", defaultOp: "<", defaultValue: 1000, description: "시가총액 (백만 달러, 예: 1000 = $1B)" },
  { key: "enterprise_value_m", label: "Enterprise Value (기업가치 EV, $M)", shortLabel: "EV", category: "밸류에이션", unit: "usd_m", defaultOp: "<", defaultValue: 2000, description: "기업가치 = 시총 + 순부채 ($M)" },
  { key: "price", label: "Price (현재 주가, $)", shortLabel: "주가", category: "밸류에이션", unit: "usd", defaultOp: ">", defaultValue: 5, description: "최근 종가 ($)" },
  { key: "pe_ttm", label: "P/E Ratio (TTM)", shortLabel: "P/E", category: "밸류에이션", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 20, description: "시가총액 ÷ TTM 순이익" },
  { key: "forward_pe", label: "Forward P/E (선행 P/E)", shortLabel: "Fwd P/E", category: "밸류에이션", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 18, description: "주가 ÷ 애널리스트 선행 EPS 추정치 (Yahoo Finance)" },
  { key: "pe_3y_avg", label: "3 Year Avg P/E (3년 평균 P/E)", shortLabel: "3Y평균P/E", category: "밸류에이션", unit: "multiple", defaultOp: "<", defaultValue: 25, description: "최근 3년 평균 주가 ÷ 3년 평균 EPS" },
  { key: "pe_vs_3y_avg_pct", label: "P/E % of 3Y Avg P/E (3년 평균 대비 %)", shortLabel: "P/E vs 3Y%", category: "밸류에이션", popular: true, unit: "pct", defaultOp: "<", defaultValue: 50, description: "현재 P/E ÷ 3년 평균 P/E × 100 (낮을수록 과거 대비 저평가)" },
  { key: "peg_ratio", label: "PEG Ratio (P/E ÷ 3Y EPS CAGR)", shortLabel: "PEG", category: "밸류에이션", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 1, description: "P/E ÷ 3년 연평균 EPS 성장률" },
  { key: "pb_ratio", label: "Price / Book (P/B)", shortLabel: "P/B", category: "밸류에이션", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 5, description: "주가순자산비율" },
  { key: "ps_ratio", label: "Price / Sales (P/S)", shortLabel: "P/S", category: "밸류에이션", unit: "multiple", defaultOp: "<", defaultValue: 3, description: "주가매출비율" },
  { key: "p_fcf", label: "Price / Free Cash Flow (P/FCF)", shortLabel: "P/FCF", category: "밸류에이션", unit: "multiple", defaultOp: "<", defaultValue: 15, description: "시가총액 ÷ TTM FCF" },
  { key: "ev_ebitda", label: "EV / EBITDA", shortLabel: "EV/EBITDA", category: "밸류에이션", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 15, description: "기업가치 ÷ TTM EBITDA" },
  { key: "ev_ebit", label: "EV / EBIT", shortLabel: "EV/EBIT", category: "밸류에이션", unit: "multiple", defaultOp: "<", defaultValue: 15, description: "기업가치 ÷ TTM 영업이익" },
  { key: "ev_revenue", label: "EV / Revenue", shortLabel: "EV/매출", category: "밸류에이션", unit: "multiple", defaultOp: "<", defaultValue: 3, description: "기업가치 ÷ TTM 매출액" },
  { key: "fcf_yield", label: "Free Cash Flow Yield (FCF 수익률, %)", shortLabel: "FCF Yield", category: "밸류에이션", popular: true, unit: "pct", defaultOp: ">", defaultValue: 5, description: "TTM FCF ÷ 시가총액 (%)" },
  { key: "earnings_yield", label: "Earnings Yield (이익수익률, %)", shortLabel: "이익수익률", category: "밸류에이션", unit: "pct", defaultOp: ">", defaultValue: 6, description: "TTM 순이익 ÷ 시가총액 (%)" },
  { key: "dividend_yield", label: "Dividend Yield (배당수익률, %)", shortLabel: "배당률", category: "밸류에이션", unit: "pct", defaultOp: ">", defaultValue: 2, description: "TTM 현금배당 ÷ 시가총액 (%)" },

  // Profitability & Efficiency
  { key: "roic", label: "ROIC (TTM, %)", shortLabel: "ROIC", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 12개월 투하자본수익률" },
  { key: "roic_5y_avg", label: "Avg ROIC (5Y 평균 ROIC, %)", shortLabel: "5Y ROIC", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 5개 회계연도 평균 ROIC" },
  { key: "croic", label: "Cash ROIC (CROIC, %)", shortLabel: "CROIC", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 12, description: "TTM FCF ÷ 투하자본" },
  { key: "roe", label: "Return on Equity (ROE, %)", shortLabel: "ROE", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 15, description: "자기자본이익률" },
  { key: "roa", label: "Return on Assets (ROA, %)", shortLabel: "ROA", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 5, description: "총자산이익률" },
  { key: "gross_margin", label: "Gross Profit Margin (매출총이익률, %)", shortLabel: "GPM", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 40, description: "매출총이익 ÷ 매출액" },
  { key: "operating_margin", label: "Operating Income Margin (영업이익률, %)", shortLabel: "OPM", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "영업이익 ÷ 매출액" },
  { key: "operating_margin_5y_avg", label: "Avg Operating Margin (5Y 평균 영업이익률, %)", shortLabel: "5Y OPM", category: "수익성 · 효율", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 5개 회계연도 평균 영업이익률" },
  { key: "net_margin", label: "Net Profit Margin (순이익률, %)", shortLabel: "순이익률", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 10, description: "순이익 ÷ 매출액" },
  { key: "ebitda_margin", label: "EBITDA Margin (%)", shortLabel: "EBITDA%", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 20, description: "EBITDA ÷ 매출액" },
  { key: "fcf_margin", label: "FCF Margin (잉여현금흐름 마진, %)", shortLabel: "FCF%", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 10, description: "FCF ÷ 매출액" },
  { key: "capex_margin", label: "CapEx / Revenue (설비투자 비율, %)", shortLabel: "CapEx%", category: "수익성 · 효율", unit: "pct", defaultOp: "<", defaultValue: 10, description: "설비투자 ÷ 매출액 (낮을수록 자본경량형)" },
  { key: "asset_turnover", label: "Asset Turnover (총자산회전율, x)", shortLabel: "자산회전", category: "수익성 · 효율", unit: "multiple", defaultOp: ">", defaultValue: 0.7, description: "매출액 ÷ 총자산" },
  { key: "fcf_conversion", label: "FCF / Net Income (현금전환율, %)", shortLabel: "FCF전환", category: "수익성 · 효율", unit: "pct", defaultOp: ">", defaultValue: 80, description: "FCF ÷ 순이익 (이익의 질)" },

  // Growth
  { key: "revenue_growth_1y", label: "Revenue Growth (1Y, %)", shortLabel: "매출 1Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 1년 매출 성장률" },
  { key: "revenue_cagr_3y", label: "Revenue CAGR (3Y, %)", shortLabel: "매출 3Y%", category: "성장률", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 3년 연평균 매출 성장률" },
  { key: "revenue_cagr_5y", label: "Revenue CAGR (5Y, %)", shortLabel: "매출 5Y%", category: "성장률", popular: true, unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 5년 연평균 매출 성장률" },
  { key: "operating_income_growth_1y", label: "Operating Income Growth (1Y, %)", shortLabel: "영업익 1Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 1년 영업이익 성장률" },
  { key: "operating_income_cagr_3y", label: "Operating Income CAGR (3Y, %)", shortLabel: "영업익 3Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 3년 연평균 영업이익 성장률" },
  { key: "eps_growth_1y", label: "Diluted EPS Growth (1Y, %)", shortLabel: "EPS 1Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 1년 희석 EPS 성장률" },
  { key: "eps_cagr_3y", label: "Diluted EPS CAGR (3Y, %)", shortLabel: "EPS 3Y%", category: "성장률", popular: true, unit: "pct", defaultOp: ">", defaultValue: 15, description: "최근 3년 연평균 희석 EPS 성장률" },
  { key: "eps_cagr_5y", label: "Diluted EPS CAGR (5Y, %)", shortLabel: "EPS 5Y%", category: "성장률", popular: true, unit: "pct", defaultOp: ">", defaultValue: 12, description: "최근 5년 연평균 희석 EPS 성장률" },
  { key: "fcf_growth_1y", label: "FCF Growth (1Y, %)", shortLabel: "FCF 1Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 1년 FCF 성장률" },
  { key: "fcf_cagr_3y", label: "FCF CAGR (3Y, %)", shortLabel: "FCF 3Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 12, description: "최근 3년 연평균 FCF 성장률" },
  { key: "bvps_cagr_3y", label: "Book Value/Share CAGR (3Y, %)", shortLabel: "BPS 3Y%", category: "성장률", unit: "pct", defaultOp: ">", defaultValue: 10, description: "최근 3년 주당순자산 연평균 성장률" },
  { key: "shares_change_3y_pct", label: "Shares Count Change (3Y, %)", shortLabel: "주식수 3Y%", category: "성장률", popular: true, unit: "pct", defaultOp: "<", defaultValue: 0, description: "3년간 발행주식수 변화율 (음수 = 자사주 소각)" },

  // Financials
  { key: "revenue_ttm_m", label: "Revenue TTM ($M)", shortLabel: "매출(TTM)", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 100, description: "최근 12개월 매출액 ($M)" },
  { key: "gross_profit_ttm_m", label: "Gross Profit TTM ($M)", shortLabel: "매출총익", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 50, description: "최근 12개월 매출총이익 ($M)" },
  { key: "operating_income_ttm_m", label: "Operating Income TTM ($M)", shortLabel: "영업이익", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 20, description: "최근 12개월 영업이익 ($M)" },
  { key: "ebitda_ttm_m", label: "EBITDA TTM ($M)", shortLabel: "EBITDA", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 30, description: "최근 12개월 EBITDA ($M)" },
  { key: "net_income_ttm_m", label: "Net Income TTM ($M)", shortLabel: "순이익", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 10, description: "최근 12개월 순이익 ($M)" },
  { key: "fcf_ttm_m", label: "Free Cash Flow TTM ($M)", shortLabel: "FCF", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 10, description: "최근 12개월 FCF ($M)" },
  { key: "ocf_ttm_m", label: "Operating Cash Flow TTM ($M)", shortLabel: "영업CF", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 20, description: "최근 12개월 영업현금흐름 ($M)" },
  { key: "capex_ttm_m", label: "CapEx TTM ($M)", shortLabel: "CapEx", category: "재무제표", unit: "usd_m", defaultOp: "<", defaultValue: 100, description: "최근 12개월 설비투자 ($M)" },
  { key: "diluted_eps_ttm", label: "Diluted EPS TTM ($)", shortLabel: "EPS", category: "재무제표", unit: "usd", defaultOp: ">", defaultValue: 1, description: "최근 12개월 희석 EPS ($)" },
  { key: "total_cash_m", label: "Cash & Short-Term Inv ($M)", shortLabel: "현금", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 50, description: "현금성자산 ($M)" },
  { key: "total_debt_m", label: "Total Debt ($M)", shortLabel: "총부채", category: "재무제표", unit: "usd_m", defaultOp: "<", defaultValue: 500, description: "총차입금 ($M)" },
  { key: "net_debt_m", label: "Net Debt ($M)", shortLabel: "순부채", category: "재무제표", unit: "usd_m", defaultOp: "<", defaultValue: 0, description: "순부채 = 총차입금 - 현금 (음수 = 순현금)" },
  { key: "equity_m", label: "Stockholders Equity ($M)", shortLabel: "자본", category: "재무제표", unit: "usd_m", defaultOp: ">", defaultValue: 100, description: "자기자본 ($M)" },
  { key: "shares_m", label: "Shares Outstanding (M)", shortLabel: "주식수", category: "재무제표", unit: "shares_m", defaultOp: "<", defaultValue: 500, description: "발행주식수 (백만주)" },

  // Risk & Health
  { key: "debt_to_equity", label: "Debt / Equity (부채비율, x)", shortLabel: "D/E", category: "재무건전성 · 리스크", unit: "multiple", defaultOp: "<", defaultValue: 1, description: "총차입금 ÷ 자기자본" },
  { key: "net_debt_to_ebitda", label: "Net Debt / EBITDA (x)", shortLabel: "순부채/EBITDA", category: "재무건전성 · 리스크", popular: true, unit: "multiple", defaultOp: "<", defaultValue: 2, description: "순부채 ÷ TTM EBITDA" },
  { key: "total_debt_to_fcf", label: "Total Debt / FCF (x)", shortLabel: "부채/FCF", category: "재무건전성 · 리스크", unit: "multiple", defaultOp: "<", defaultValue: 3, description: "총차입금 ÷ TTM FCF" },
  { key: "current_ratio", label: "Current Ratio (유동비율, x)", shortLabel: "유동비율", category: "재무건전성 · 리스크", unit: "multiple", defaultOp: ">", defaultValue: 1.5, description: "유동자산 ÷ 유동부채" },
  { key: "cash_ratio", label: "Cash Ratio (현금비율, x)", shortLabel: "현금비율", category: "재무건전성 · 리스크", unit: "multiple", defaultOp: ">", defaultValue: 0.5, description: "현금성자산 ÷ 유동부채" },
  { key: "interest_coverage", label: "Interest Coverage (이자보상배율, x)", shortLabel: "이자보상", category: "재무건전성 · 리스크", unit: "multiple", defaultOp: ">", defaultValue: 5, description: "영업이익 ÷ 이자비용" },
  { key: "altman_z", label: "Altman Z-Score (파산위험 점수)", shortLabel: "Altman Z", category: "재무건전성 · 리스크", popular: true, unit: "score", defaultOp: ">", defaultValue: 3, description: "3.0 이상 안전, 1.8 미만 주의" },
  { key: "piotroski_f", label: "Piotroski F-Score (0~9점)", shortLabel: "F-Score", category: "재무건전성 · 리스크", popular: true, unit: "score", defaultOp: ">=", defaultValue: 7, description: "재무건전성 9점 만점 스코어 (7점 이상 우량)" },

  // Momentum & Price
  { key: "return_1m", label: "1 Month Price Return (%)", shortLabel: "1M%", category: "주가 · 모멘텀", unit: "pct", defaultOp: "<", defaultValue: 0, description: "최근 1개월 주가 수익률" },
  { key: "return_3m", label: "3 Month Price Return (%)", shortLabel: "3M%", category: "주가 · 모멘텀", popular: true, unit: "pct", defaultOp: "<", defaultValue: 0, description: "최근 3개월 주가 수익률" },
  { key: "return_6m", label: "6 Month Price Return (%)", shortLabel: "6M%", category: "주가 · 모멘텀", popular: true, unit: "pct", defaultOp: "<", defaultValue: 10, description: "최근 6개월 주가 수익률" },
  { key: "return_1y", label: "1 Year Price Return (%)", shortLabel: "1Y%", category: "주가 · 모멘텀", unit: "pct", defaultOp: "<", defaultValue: 0, description: "최근 1년 주가 수익률" },
  { key: "high_52w", label: "52 Week High ($)", shortLabel: "52W 고", category: "주가 · 모멘텀", unit: "usd", defaultOp: ">", defaultValue: 10, description: "52주 최고가" },
  { key: "low_52w", label: "52 Week Low ($)", shortLabel: "52W 저", category: "주가 · 모멘텀", unit: "usd", defaultOp: ">", defaultValue: 5, description: "52주 최저가" },
  { key: "pct_from_52w_low", label: "% Above 52W Low (52주 저점 대비 %, +)", shortLabel: "52W저점+", category: "주가 · 모멘텀", popular: true, unit: "pct", defaultOp: "<", defaultValue: 30, description: "현재가가 52주 저점 대비 얼마나 위에 있는지 (%)" },
  { key: "pct_from_52w_high", label: "% From 52W High (52주 고점 대비 %, -)", shortLabel: "52W고점-", category: "주가 · 모멘텀", unit: "pct", defaultOp: "<", defaultValue: -20, description: "52주 고점 대비 낙폭 (%)" },
];

export const SCREENER_METRIC_MAP = new Map<string, ScreenerMetricDef>(
  SCREENER_METRICS.map((m) => [m.key, m])
);

export const SCREENER_VIEWS: {
  id: string;
  label: string;
  columns: string[];
}[] = [
  {
    id: "tamin",
    label: "타민 뷰",
    columns: [
      "market_cap_m",
      "price",
      "pe_ttm",
      "forward_pe",
      "fcf_yield",
      "roic_5y_avg",
      "operating_margin_5y_avg",
      "gross_margin",
      "revenue_cagr_5y",
      "eps_cagr_5y",
      "net_debt_to_ebitda",
      "low_52w",
      "high_52w",
      "piotroski_f",
    ],
  },
  {
    id: "summary",
    label: "필터 요약",
    columns: ["market_cap_m", "price"],
  },
  {
    id: "valuation",
    label: "밸류에이션",
    columns: [
      "market_cap_m",
      "price",
      "pe_ttm",
      "forward_pe",
      "pe_3y_avg",
      "pe_vs_3y_avg_pct",
      "peg_ratio",
      "ev_ebitda",
      "ev_ebit",
      "p_fcf",
      "fcf_yield",
      "pb_ratio",
      "ps_ratio",
      "dividend_yield",
    ],
  },
  {
    id: "efficiency",
    label: "수익성 · 효율",
    columns: [
      "roic",
      "roic_5y_avg",
      "croic",
      "roe",
      "roa",
      "gross_margin",
      "operating_margin",
      "operating_margin_5y_avg",
      "fcf_margin",
      "capex_margin",
      "asset_turnover",
      "fcf_conversion",
    ],
  },
  {
    id: "growth",
    label: "성장률",
    columns: [
      "revenue_ttm_m",
      "revenue_growth_1y",
      "revenue_cagr_3y",
      "revenue_cagr_5y",
      "operating_income_cagr_3y",
      "eps_growth_1y",
      "eps_cagr_3y",
      "eps_cagr_5y",
      "fcf_cagr_3y",
      "shares_change_3y_pct",
    ],
  },
  {
    id: "risk",
    label: "리스크 · 모멘텀",
    columns: [
      "debt_to_equity",
      "net_debt_to_ebitda",
      "total_debt_to_fcf",
      "current_ratio",
      "interest_coverage",
      "altman_z",
      "piotroski_f",
      "return_3m",
      "return_6m",
      "return_1y",
      "pct_from_52w_low",
      "pct_from_52w_high",
    ],
  },
];

export const STRATEGY_TEMPLATES: {
  name: string;
  description: string;
  config: ScreenerConfig;
}[] = [
  {
    name: "피오트로스키 F-Score 8+",
    description: "재무건전성 8점 이상 + 저PER 가치주",
    config: {
      matchMode: "all",
      sectors: [],
      exchanges: [],
      activeView: "risk",
      sortBy: "fcf_yield",
      sortDir: "desc",
      filters: [
        { metric: "piotroski_f", op: ">=", value: 8 },
        { metric: "market_cap_m", op: ">=", value: 200 },
        { metric: "pe_ttm", op: "<", value: 20 },
      ],
    },
  },
  {
    name: "현금이 왕 (Cash is King)",
    description: "순현금 + 높은 FCF Yield + 고ROIC",
    config: {
      matchMode: "all",
      sectors: [],
      exchanges: [],
      activeView: "tamin",
      sortBy: "fcf_yield",
      sortDir: "desc",
      filters: [
        { metric: "fcf_yield", op: ">", value: 7 },
        { metric: "net_debt_m", op: "<", value: 0 },
        { metric: "roic_5y_avg", op: ">", value: 12 },
        { metric: "market_cap_m", op: ">=", value: 300 },
      ],
    },
  },
  {
    name: "52주 신저가 우량주",
    description: "52주 저점 부근 + 5년 고ROIC·고마진",
    config: {
      matchMode: "all",
      sectors: [],
      exchanges: [],
      activeView: "tamin",
      sortBy: "roic_5y_avg",
      sortDir: "desc",
      filters: [
        { metric: "pct_from_52w_low", op: "<", value: 15 },
        { metric: "roic_5y_avg", op: ">", value: 15 },
        { metric: "operating_margin", op: ">", value: 15 },
        { metric: "net_debt_to_ebitda", op: "<", value: 2 },
      ],
    },
  },
  {
    name: "자사주 소각 + 고ROIC",
    description: "3년간 주식수 5% 이상 감소 + 고ROIC·현금창출",
    config: {
      matchMode: "all",
      sectors: [],
      exchanges: [],
      activeView: "growth",
      sortBy: "shares_change_3y_pct",
      sortDir: "asc",
      filters: [
        { metric: "shares_change_3y_pct", op: "<", value: -5 },
        { metric: "roic_5y_avg", op: ">", value: 18 },
        { metric: "fcf_yield", op: ">", value: 4 },
        { metric: "market_cap_m", op: ">=", value: 500 },
      ],
    },
  },
];

export function formatScreenerValue(
  val: number | null | undefined,
  unit: ScreenerUnit
): string {
  if (val == null || !Number.isFinite(Number(val))) return "-";
  const n = Number(val);
  switch (unit) {
    case "usd":
      return `$${n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    case "usd_m": {
      const abs = Math.abs(n);
      const sign = n < 0 ? "-" : "";
      if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}T`;
      if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(2)}B`;
      return `${sign}$${abs.toFixed(1)}M`;
    }
    case "pct":
      return `${n.toFixed(1)}%`;
    case "multiple":
      return `${n.toFixed(2)}x`;
    case "score":
      return Number.isInteger(n) ? String(n) : n.toFixed(2);
    case "shares_m":
      return Math.abs(n) >= 1000
        ? `${(n / 1000).toFixed(2)}B`
        : `${n.toFixed(1)}M`;
  }
}
