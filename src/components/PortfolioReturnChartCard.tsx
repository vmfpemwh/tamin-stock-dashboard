"use client";

import { useEffect, useMemo, useState } from "react";
import { RefreshCw, TrendingUp } from "lucide-react";
import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency } from "@/lib/format";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

type RangeKey = "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "MAX";
type ReturnMode = "twr" | "simple";

const RANGES: Array<{ key: RangeKey; label: string; days: number | null }> = [
  { key: "1W", label: "1주", days: 7 },
  { key: "1M", label: "1달", days: 31 },
  { key: "3M", label: "3달", days: 92 },
  { key: "6M", label: "6달", days: 183 },
  { key: "YTD", label: "YTD", days: -1 },
  { key: "1Y", label: "1년", days: 365 },
  { key: "3Y", label: "3년", days: 365 * 3 },
  { key: "5Y", label: "5년", days: 365 * 5 },
  { key: "MAX", label: "Max", days: null },
];

interface ReturnPoint {
  date: string;
  twr_pct: number;
  sp500_twr_pct: number | null;
  return_pct: number;
  market_value: number;
  cost_basis: number;
  gain_usd: number;
}

interface ChartDisplayPoint extends ReturnPoint {
  plot_port: number;
  plot_spx: number | null;
}

interface PerfPayload {
  as_of_date: string;
  inception_date: string | null;
  current_twr_pct: number | null;
  current_cagr_pct: number | null;
  current_sp500_twr_pct: number | null;
  current_return_pct: number | null;
  current_market_value: number;
  current_cost_basis: number;
  current_gain_usd: number;
  total_dividends_usd?: number;
  cash_balance_usd?: number;
  ltcg_adjusted_tickers: string[];
  series: ReturnPoint[];
  source: string;
}

export function PortfolioReturnChartCard() {
  const { privacyMode } = useDashboardPreferences();
  const [data, setData] = useState<PerfPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<RangeKey>("MAX");
  const [mode, setMode] = useState<ReturnMode>("twr");

  async function load(refresh = false) {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/portfolio/performance${refresh ? "?refresh=1" : ""}`
      );
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(false);
  }, []);

  const displayed = useMemo<ChartDisplayPoint[]>(() => {
    const series = data?.series ?? [];
    if (!series.length) return [];

    const cfg = RANGES.find((r) => r.key === range)!;
    let sliced = series;
    if (cfg.days === -1) {
      const latestYear = series[series.length - 1].date.slice(0, 4);
      sliced = series.filter((pt) => pt.date >= `${latestYear}-01-01`);
    } else if (cfg.days != null) {
      const latestDate = new Date(series[series.length - 1].date);
      const cutoff = new Date(latestDate.getTime() - cfg.days * 86400000)
        .toISOString()
        .slice(0, 10);
      sliced = series.filter((pt) => pt.date >= cutoff);
    }

    if (sliced.length === 0) return [];

    // Rebase TWR & S&P 500 to 0% at the start of the selected window (TradingView style)
    const basePortFactor = 1 + sliced[0].twr_pct / 100;
    const baseSpxFactor =
      sliced[0].sp500_twr_pct != null ? 1 + sliced[0].sp500_twr_pct / 100 : null;

    const mapped: ChartDisplayPoint[] = sliced.map((pt) => {
      if (mode === "simple") {
        return {
          ...pt,
          plot_port: pt.return_pct,
          plot_spx: null,
        };
      }
      const portRebased =
        range === "MAX"
          ? pt.twr_pct
          : Number(
              (((1 + pt.twr_pct / 100) / basePortFactor - 1) * 100).toFixed(2)
            );
      const spxRebased =
        pt.sp500_twr_pct != null && baseSpxFactor != null && baseSpxFactor > 0
          ? range === "MAX"
            ? pt.sp500_twr_pct
            : Number(
                (
                  ((1 + pt.sp500_twr_pct / 100) / baseSpxFactor - 1) *
                  100
                ).toFixed(2)
              )
          : null;
      return {
        ...pt,
        plot_port: portRebased,
        plot_spx: spxRebased,
      };
    });

    if (mapped.length <= 280) return mapped;
    const step = Math.ceil(mapped.length / 260);
    return mapped.filter(
      (_, idx) => idx % step === 0 || idx === mapped.length - 1
    );
  }, [data?.series, range, mode]);

  const headlineReturn =
    displayed.length > 0
      ? displayed[displayed.length - 1].plot_port
      : mode === "twr"
      ? data?.current_twr_pct ?? null
      : data?.current_return_pct ?? null;

  const headlineSpx =
    mode === "twr" && displayed.length > 0
      ? displayed[displayed.length - 1].plot_spx
      : null;

  const isPositive = (headlineReturn ?? 0) >= 0;
  const lineColor = isPositive ? "#10b981" : "#f43f5e";

  return (
    <div className="rounded-xl border card-surface p-4 flex flex-col">
      {/* Header matching VIX / TradingView Performance Card */}
      <div className="flex flex-wrap items-start justify-between gap-2 mb-1">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
              전체 계좌 누적 수익률
              {mode === "twr"
                ? " (시간가중 TWR · 현금유입 희석 제거)"
                : " (단순 원가수익률 · LTCG 이전 원가)"}
            </span>
            {data?.as_of_date && (
              <span className="text-[10px] text-slate-400 tabular-nums">
                · 기준 {data.as_of_date}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-2.5 mt-1">
            <span
              className={`text-2xl font-bold tabular-nums ${
                isPositive
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {headlineReturn != null
                ? `${headlineReturn >= 0 ? "+" : ""}${headlineReturn.toFixed(1)}%`
                : loading
                ? "계산 중..."
                : "-"}
            </span>

            {mode === "twr" && headlineSpx != null && (
              <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                vs S&amp;P 500{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {headlineSpx >= 0 ? "+" : ""}
                  {headlineSpx.toFixed(1)}%
                </strong>
                {headlineReturn != null && (
                  <span
                    className={`ml-1 ${
                      headlineReturn - headlineSpx >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    (알파 {headlineReturn - headlineSpx >= 0 ? "+" : ""}
                    {(headlineReturn - headlineSpx).toFixed(1)}%p)
                  </span>
                )}
              </span>
            )}

            {mode === "twr" && range === "MAX" && data?.current_cagr_pct != null && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 font-semibold tabular-nums">
                연환산 {data.current_cagr_pct.toFixed(1)}%
              </span>
            )}
          </div>

          {data && data.current_cost_basis > 0 && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              미실현 평가손익{" "}
              <strong
                className={
                  data.current_gain_usd >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }
              >
                {privacyMode
                  ? "••••"
                  : `${data.current_gain_usd >= 0 ? "+" : ""}${formatCurrency(data.current_gain_usd)}`}{" "}
                (
                {data.current_return_pct != null
                  ? `${data.current_return_pct >= 0 ? "+" : ""}${data.current_return_pct.toFixed(1)}%`
                  : "-"}
                )
              </strong>{" "}
              · 평가액{" "}
              {privacyMode ? "••••" : formatCurrency(data.current_market_value)} / 실제 원가{" "}
              {privacyMode ? "••••" : formatCurrency(data.current_cost_basis)}
              {data.total_dividends_usd != null && data.total_dividends_usd > 0 && (
                <> · 누적 배당 {privacyMode ? "••••" : formatCurrency(data.total_dividends_usd)}</>
              )}
              {data.cash_balance_usd != null && data.cash_balance_usd > 0 && (
                <> · 현금 {privacyMode ? "••••" : formatCurrency(data.cash_balance_usd)}</>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* TWR vs Simple ROI toggle */}
          <div className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
            <button
              onClick={() => setMode("twr")}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                mode === "twr"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold"
                  : "text-slate-500"
              }`}
            >
              시간가중 (TWR)
            </button>
            <button
              onClick={() => setMode("simple")}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                mode === "simple"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold"
                  : "text-slate-500"
              }`}
            >
              원가수익률
            </button>
          </div>

          {data?.ltcg_adjusted_tickers &&
            data.ltcg_adjusted_tickers.length > 0 && (
              <span className="text-[10px] px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium">
                LTCG 보정: {data.ltcg_adjusted_tickers.join(", ")}
              </span>
            )}

          <button
            onClick={() => void load(true)}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] text-slate-500 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Period selector pills (Google Finance / VIX style + Max) */}
      <div className="flex flex-wrap items-center gap-1 my-2">
        {RANGES.map((r) => (
          <button
            key={r.key}
            onClick={() => setRange(r.key)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              range === r.key
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent"
            }`}
          >
            {r.label}
          </button>
        ))}
        {displayed.length > 0 && (
          <span className="ml-auto text-[10px] text-slate-400 tabular-nums">
            {displayed[0].date} ~ {displayed[displayed.length - 1].date}
          </span>
        )}
      </div>

      {/* Area + S&P 500 Benchmark Chart */}
      <div className="h-56 w-full mt-1">
        {loading && displayed.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            전 계좌 과거 주가 및 시간가중 누적 수익률(TWR)을 계산하는 중...
          </div>
        ) : displayed.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            동기화된 보유종목이 없습니다. /accounts에서 계좌를 먼저 동기화해 주세요.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={displayed}
              margin={{ top: 6, right: 8, left: -10, bottom: 0 }}
            >
              <defs>
                <linearGradient id="gradPortfolioRet" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={lineColor} stopOpacity={0.26} />
                  <stop offset="95%" stopColor={lineColor} stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={false}
                minTickGap={38}
                tickFormatter={(d: string) =>
                  range === "1W" || range === "1M"
                    ? d.slice(5)
                    : range === "MAX"
                    ? d.slice(0, 4)
                    : d.slice(0, 7)
                }
              />
              <YAxis
                domain={["auto", "auto"]}
                tick={{ fontSize: 10, fill: "#94a3b8" }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-card)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "var(--text-main)",
                }}
                formatter={(val, name, props) => {
                  const pt = props.payload as ChartDisplayPoint;
                  if (name === "plot_spx") {
                    const n = Number(val);
                    return [`${n >= 0 ? "+" : ""}${n.toFixed(1)}%`, "S&P 500"];
                  }
                  return [
                    `${pt.plot_port >= 0 ? "+" : ""}${pt.plot_port.toFixed(1)}% · 평가액 ${formatCurrency(pt.market_value)} (원가 ${formatCurrency(pt.cost_basis)})`,
                    mode === "twr" ? "내 포트폴리오 (TWR)" : "원가수익률",
                  ];
                }}
              />
              <ReferenceLine
                y={0}
                stroke="#64748b"
                strokeDasharray="3 3"
                strokeOpacity={0.5}
              />
              <Area
                type="monotone"
                dataKey="plot_port"
                stroke={lineColor}
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#gradPortfolioRet)"
                dot={false}
                isAnimationActive={false}
              />
              {mode === "twr" && (
                <Line
                  type="monotone"
                  dataKey="plot_spx"
                  stroke="#94a3b8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {data?.source && (
        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
          <span>출처: {data.source}</span>
          {mode === "twr" && (
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-emerald-500 inline-block" />내 포트폴리오
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 border-t border-dashed border-slate-400 inline-block" />
                S&amp;P 500
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
