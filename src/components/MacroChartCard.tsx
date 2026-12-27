"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MacroSeriesPoint } from "@/lib/types";

type RangeKey = "1W" | "1M" | "1Y" | "3Y" | "5Y" | "MAX";

const RANGES: Array<{ key: RangeKey; label: string; days: number | null }> = [
  { key: "1W", label: "1주", days: 7 },
  { key: "1M", label: "1달", days: 31 },
  { key: "1Y", label: "1년", days: 365 },
  { key: "3Y", label: "3년", days: 365 * 3 },
  { key: "5Y", label: "5년", days: 365 * 5 },
  { key: "MAX", label: "Max", days: null },
];

interface MacroChartCardProps {
  title: string;
  currentValue: number | null;
  unit?: string;
  badgeText?: string;
  badgeClass?: string;
  series: MacroSeriesPoint[];
  referenceValue?: number;
  referenceLabel?: string;
  sourceLabel?: string;
  updatedAtLabel?: string;
  accentColor?: string;
  invertDeltaColor?: boolean;
  compact?: boolean;
  loading?: boolean;
}

export function MacroChartCard({
  title,
  currentValue,
  unit = "",
  badgeText,
  badgeClass = "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
  series,
  referenceValue,
  referenceLabel,
  sourceLabel,
  updatedAtLabel,
  accentColor = "#10b981",
  invertDeltaColor = false,
  compact = false,
  loading = false,
}: MacroChartCardProps) {
  const [range, setRange] = useState<RangeKey>("1Y");

  const filtered = useMemo(() => {
    if (!series.length) return [];
    const cfg = RANGES.find((r) => r.key === range)!;
    let sliced = series;
    if (cfg.days != null) {
      const latestDate = new Date(series[series.length - 1].date);
      const cutoff = new Date(latestDate.getTime() - cfg.days * 86400000)
        .toISOString()
        .slice(0, 10);
      sliced = series.filter((pt) => pt.date >= cutoff);
    }
    if (sliced.length <= 280) return sliced;
    const step = Math.ceil(sliced.length / 260);
    return sliced.filter((_, idx) => idx % step === 0 || idx === sliced.length - 1);
  }, [series, range]);

  const delta = useMemo(() => {
    if (filtered.length < 2) return null;
    const first = filtered[0].value;
    const last = filtered[filtered.length - 1].value;
    const diff = last - first;
    const pct = first ? (diff / first) * 100 : 0;
    return { diff, pct };
  }, [filtered]);

  const gradId = `grad-${title.replace(/[^a-zA-Z0-9]/g, "")}`;
  const isUp = (delta?.diff ?? 0) >= 0;
  const lineColor =
    delta == null
      ? accentColor
      : invertDeltaColor
      ? isUp
        ? "#f43f5e"
        : "#10b981"
      : isUp
      ? "#10b981"
      : "#f43f5e";

  return (
    <div className={`rounded-xl border card-surface ${compact ? "p-3" : "p-4"} flex flex-col`}>
      {/* Header row with title + big value + badge + updated timestamp */}
      <div className="flex items-start justify-between gap-2 mb-1">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {title}
            </span>
            {updatedAtLabel && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                · {updatedAtLabel}
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span
              className={`${
                compact ? "text-xl" : "text-2xl"
              } font-bold tabular-nums text-slate-900 dark:text-white`}
            >
              {currentValue != null
                ? `${currentValue.toFixed(unit === "%" ? 2 : currentValue >= 100 ? 1 : 2)}${unit}`
                : "-"}
            </span>
            {delta && (
              <span
                className={`text-xs font-semibold tabular-nums ${
                  (invertDeltaColor ? !isUp : isUp)
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {delta.diff >= 0 ? "+" : ""}
                {delta.diff.toFixed(2)} ({delta.pct >= 0 ? "+" : ""}
                {delta.pct.toFixed(1)}%)
              </span>
            )}
          </div>
        </div>

        {badgeText && (
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full border font-medium shrink-0 ${badgeClass}`}
          >
            {badgeText}
          </span>
        )}
      </div>

      {/* Period selector pills (Google Finance style + Max) */}
      <div className={`flex flex-wrap items-center gap-1 ${compact ? "my-1.5" : "my-2"}`}>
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
        {filtered.length > 0 && (
          <span className="ml-auto text-[10px] text-slate-400 tabular-nums">
            {filtered[0].date} ~ {filtered[filtered.length - 1].date}
          </span>
        )}
      </div>

      {/* Interactive Area Chart */}
      <div className={`${compact ? "h-32" : "h-44"} w-full mt-1`}>
        {loading && filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            시계열 불러오는 중...
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            시계열 데이터가 없습니다.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={filtered}
              margin={{ top: 6, right: 6, left: -22, bottom: 0 }}
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={lineColor} stopOpacity={0.28} />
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
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-card)",
                  borderRadius: "8px",
                  fontSize: "12px",
                  color: "var(--text-main)",
                }}
                formatter={(val) => [
                  `${Number(val).toFixed(2)}${unit}`,
                  title,
                ]}
              />
              {referenceValue != null && (
                <ReferenceLine
                  y={referenceValue}
                  stroke="#f59e0b"
                  strokeDasharray="3 3"
                  label={{
                    value: referenceLabel || String(referenceValue),
                    position: "insideTopRight",
                    fill: "#f59e0b",
                    fontSize: 10,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey="value"
                stroke={lineColor}
                strokeWidth={2}
                fillOpacity={1}
                fill={`url(#${gradId})`}
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Data Source Attribution */}
      {sourceLabel && (
        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-[10px] text-slate-400">
          출처: {sourceLabel}
        </div>
      )}
    </div>
  );
}
