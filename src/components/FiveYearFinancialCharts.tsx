"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FiveYearMetricPoint } from "@/lib/types";

interface Props {
  ticker: string;
  initialHistory?: FiveYearMetricPoint[];
}

function formatMoneyM(val: number | null | undefined): string {
  if (val == null) return "-";
  if (Math.abs(val) >= 1000) return `$${(val / 1000).toFixed(2)}B`;
  return `$${val.toFixed(1)}M`;
}

export function FiveYearFinancialCharts({ ticker, initialHistory }: Props) {
  const [history, setHistory] = useState<FiveYearMetricPoint[]>(
    initialHistory && initialHistory.length > 0 ? initialHistory : []
  );
  const [source, setSource] = useState("SEC EDGAR + Yahoo Finance");
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");

  async function loadHistory() {
    setLoading(true);
    setNote("");
    try {
      const res = await fetch(`/api/stocks/${ticker}/financials`);
      if (res.ok) {
        const data = await res.json();
        setHistory(data.history || []);
        if (data.source) setSource(data.source);
        if (data.note) setNote(data.note);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialHistory || initialHistory.length === 0) {
      void loadHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  const charts: Array<{
    key: keyof FiveYearMetricPoint;
    title: string;
    type: "bar" | "line";
    color: string;
    format: (v: number) => string;
  }> = [
    {
      key: "roic",
      title: "ROIC (%)",
      type: "line",
      color: "#10b981",
      format: (v) => `${v.toFixed(1)}%`,
    },
    {
      key: "operating_margin",
      title: "Operating Margin",
      type: "line",
      color: "#3b82f6",
      format: (v) => `${v.toFixed(1)}%`,
    },
    {
      key: "revenue_m",
      title: "Revenue",
      type: "bar",
      color: "#6366f1",
      format: (v) => formatMoneyM(v),
    },
    {
      key: "eps",
      title: "EPS ($)",
      type: "bar",
      color: "#8b5cf6",
      format: (v) => `$${v.toFixed(2)}`,
    },
    {
      key: "operating_income_m",
      title: "Operating Income",
      type: "bar",
      color: "#0ea5e9",
      format: (v) => formatMoneyM(v),
    },
    {
      key: "fcf_m",
      title: "Free Cash Flow",
      type: "bar",
      color: "#14b8a6",
      format: (v) => formatMoneyM(v),
    },
    {
      key: "debt_to_equity",
      title: "Debt / Equity",
      type: "line",
      color: "#f59e0b",
      format: (v) => `${v.toFixed(2)}x`,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500">출처: {source}</span>
        <button
          onClick={() => void loadHistory()}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          {loading ? "불러오는 중..." : "새로고침"}
        </button>
      </div>

      {note && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          {note}
        </div>
      )}

      {loading && history.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          {ticker}의 지난 5년 재무지표를 산출하고 있습니다...
        </div>
      ) : history.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          표시할 5년 재무 데이터가 없습니다.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {charts.map((c) => {
            const validPoints = history.filter((h) => h[c.key] != null);
            const latest =
              validPoints.length > 0
                ? Number(validPoints[validPoints.length - 1][c.key])
                : null;
            return (
              <div
                key={c.key}
                className="rounded-lg border subtle-surface p-3 flex flex-col"
              >
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    {c.title}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                    {latest != null ? c.format(latest) : "-"}
                  </span>
                </div>

                <div className="h-28 w-full">
                  {validPoints.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-[11px] text-slate-400">
                      항목 미확인
                    </div>
                  ) : c.type === "bar" ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={history}
                        margin={{ top: 4, right: 4, left: -24, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--chart-grid)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="year"
                          tick={{ fontSize: 9, fill: "#94a3b8" }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 9, fill: "#94a3b8" }}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) =>
                            Math.abs(v) >= 1000
                              ? `${(v / 1000).toFixed(0)}B`
                              : String(v)
                          }
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-card)",
                            borderRadius: "8px",
                            fontSize: "11px",
                            color: "var(--text-main)",
                          }}
                          formatter={(val) => [c.format(Number(val)), c.title]}
                        />
                        <Bar
                          dataKey={c.key}
                          fill={c.color}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={history}
                        margin={{ top: 4, right: 6, left: -24, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--chart-grid)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="year"
                          tick={{ fontSize: 9, fill: "#94a3b8" }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 9, fill: "#94a3b8" }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--bg-card)",
                            borderColor: "var(--border-card)",
                            borderRadius: "8px",
                            fontSize: "11px",
                            color: "var(--text-main)",
                          }}
                          formatter={(val) => [c.format(Number(val)), c.title]}
                        />
                        <Line
                          type="monotone"
                          dataKey={c.key}
                          stroke={c.color}
                          strokeWidth={2}
                          dot={{ r: 3, fill: c.color }}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
