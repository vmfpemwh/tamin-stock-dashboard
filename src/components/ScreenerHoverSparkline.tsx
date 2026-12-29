"use client";

import { CHART_METRIC_MAP, formatChartValue } from "@/lib/chart-metrics";

// Map Screener column keys -> /api/charts/series metric keys (for 5Y hover sparklines)
export const SCREENER_TO_CHART_METRIC: Record<string, string> = {
  price: "price_close",
  market_cap_m: "market_cap",
  enterprise_value_m: "enterprise_value",
  pe_ttm: "pe_ttm",
  pe_3y_avg: "pe_ttm",
  pe_vs_3y_avg_pct: "pe_ttm",
  pb_ratio: "pb_ratio",
  ps_ratio: "ps_ratio",
  p_fcf: "p_fcf",
  ev_ebitda: "ev_ebitda",
  ev_ebit: "ev_ebit",
  ev_revenue: "ev_revenue",
  fcf_yield: "fcf_yield",
  earnings_yield: "earnings_yield",
  dividend_yield: "dividend_yield",
  roic: "roic",
  roic_5y_avg: "roic",
  croic: "croic",
  roe: "roe",
  roa: "roa",
  gross_margin: "gross_margin",
  operating_margin: "operating_margin",
  operating_margin_5y_avg: "operating_margin",
  net_margin: "net_margin",
  ebitda_margin: "ebitda_margin",
  fcf_margin: "fcf_margin",
  capex_margin: "capex_margin",
  asset_turnover: "asset_turnover",
  fcf_conversion: "fcf_conversion",
  revenue_ttm_m: "revenue",
  revenue_growth_1y: "revenue",
  revenue_cagr_3y: "revenue",
  revenue_cagr_5y: "revenue",
  gross_profit_ttm_m: "gross_profit",
  operating_income_ttm_m: "operating_income",
  operating_income_growth_1y: "operating_income",
  operating_income_cagr_3y: "operating_income",
  ebitda_ttm_m: "ebitda",
  net_income_ttm_m: "net_income",
  fcf_ttm_m: "fcf",
  fcf_growth_1y: "fcf",
  fcf_cagr_3y: "fcf",
  ocf_ttm_m: "ocf",
  capex_ttm_m: "capex",
  diluted_eps_ttm: "diluted_eps",
  eps_growth_1y: "diluted_eps",
  eps_cagr_3y: "diluted_eps",
  eps_cagr_5y: "diluted_eps",
  total_cash_m: "total_cash",
  total_debt_m: "total_debt",
  net_debt_m: "net_debt",
  equity_m: "equity",
  shares_m: "shares_outstanding",
  shares_change_3y_pct: "shares_outstanding",
  debt_to_equity: "debt_to_equity",
  net_debt_to_ebitda: "net_debt_to_ebitda",
  total_debt_to_fcf: "total_debt_to_fcf",
  current_ratio: "current_ratio",
  cash_ratio: "cash_ratio",
  interest_coverage: "interest_coverage",
};

// Pre-bundle core value metrics on the first hover of a ticker so hovering sibling columns is 0ms instant!
export const CORE_SPARKLINE_METRICS = [
  "roic",
  "operating_margin",
  "fcf_yield",
  "revenue",
  "gross_margin",
  "pe_ttm",
  "diluted_eps",
  "price_close",
];

export interface SparklinePoint {
  label: string;
  value: number;
}

export interface HoverSparklineState {
  ticker: string;
  chartMetricKey: string;
  rect: { left: number; top: number; bottom: number; width: number };
  loading: boolean;
  points: SparklinePoint[];
}

export function ScreenerHoverSparkline({
  state,
}: {
  state: HoverSparklineState | null;
}) {
  if (!state) return null;

  const def = CHART_METRIC_MAP.get(state.chartMetricKey);
  const unit = def?.unit ?? "pct";
  const pts = state.points;

  // Smart fixed positioning (never clipped by table overflow!)
  const popW = 264;
  const popH = 148;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const left = Math.max(
    12,
    Math.min(vw - popW - 12, state.rect.left + state.rect.width / 2 - popW / 2)
  );
  const showAbove = state.rect.top > popH + 20;
  const top = showAbove ? state.rect.top - popH - 8 : state.rect.bottom + 8;

  // SVG path computation
  const svgW = 236;
  const svgH = 68;
  const padX = 4;
  const padY = 6;
  let linePath = "";
  let areaPath = "";
  let minVal = 0;
  let maxVal = 0;
  let lastX = 0;
  let lastY = 0;
  let deltaText = "";
  let isUp = true;

  if (pts.length >= 2) {
    const vals = pts.map((p) => p.value);
    minVal = Math.min(...vals);
    maxVal = Math.max(...vals);
    const span = maxVal - minVal || 1;
    const coords = pts.map((p, i) => {
      const x = padX + (i / (pts.length - 1)) * (svgW - padX * 2);
      const y =
        padY + (1 - (p.value - minVal) / span) * (svgH - padY * 2);
      return { x, y };
    });
    linePath = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(svgH - padY).toFixed(1)} L${coords[0].x.toFixed(1)},${(svgH - padY).toFixed(1)} Z`;
    lastX = coords[coords.length - 1].x;
    lastY = coords[coords.length - 1].y;

    const first = pts[0].value;
    const last = pts[pts.length - 1].value;
    isUp = last >= first;
    if (unit === "pct") {
      const diff = last - first;
      deltaText = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}%p`;
    } else if (Math.abs(first) > 1e-6) {
      const pct = ((last - first) / Math.abs(first)) * 100;
      deltaText = `${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
    }
  }

  const strokeColor = isUp ? "#10b981" : "#f43f5e";

  return (
    <div
      style={{ left, top, width: popW }}
      className="fixed z-50 pointer-events-none rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0d121d]/95 backdrop-blur-md p-3 shadow-2xl space-y-1.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
            {state.ticker} · {def?.shortLabel ?? state.chartMetricKey}
          </div>
          <div className="text-[10px] text-slate-400">5년 TTM 추이</div>
        </div>
        {pts.length >= 2 && (
          <div className="text-right shrink-0">
            <div className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
              {formatChartValue(pts[pts.length - 1].value, unit)}
            </div>
            {deltaText && (
              <div
                className={`text-[10px] font-semibold tabular-nums ${
                  isUp
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-500"
                }`}
              >
                5Y {deltaText}
              </div>
            )}
          </div>
        )}
      </div>

      {state.loading ? (
        <div className="h-[68px] flex items-center justify-center text-[11px] text-slate-400">
          5년 추이 불러오는 중...
        </div>
      ) : pts.length < 2 ? (
        <div className="h-[68px] flex items-center justify-center text-[11px] text-slate-400">
          5년 시계열 데이터 부족
        </div>
      ) : (
        <>
          <svg
            width={svgW}
            height={svgH}
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full overflow-visible"
          >
            <defs>
              <linearGradient
                id="spark-grad"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#spark-grad)" />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={lastX} cy={lastY} r="3" fill={strokeColor} />
          </svg>
          <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
            <span>{pts[0].label}</span>
            <span>
              최저 {formatChartValue(minVal, unit)} · 최고{" "}
              {formatChartValue(maxVal, unit)}
            </span>
            <span>{pts[pts.length - 1].label}</span>
          </div>
        </>
      )}
    </div>
  );
}
