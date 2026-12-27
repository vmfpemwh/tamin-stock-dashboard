"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  Search,
  Plus,
  X,
  Save,
  Trash2,
  Download,
  ChevronDown,
  ChevronRight,
  LineChart as LineChartIcon,
  BarChart3,
  RefreshCw,
  Check,
  ExternalLink,
  SlidersHorizontal,
} from "lucide-react";
import {
  CHART_CATEGORIES,
  CHART_METRIC_MAP,
  CHART_METRICS,
  CHART_SERIES_COLORS,
  ChartCategory,
  formatAxisTick,
  formatChartValue,
  MetricUnit,
} from "@/lib/chart-metrics";
import type { ChartFrequency, ChartRange } from "@/lib/sec-timeseries";

export interface MetricSelection {
  key: string;
  chartType: "line" | "bar";
  color?: string;
  axis?: "left" | "right";
}

export interface ChartConfig {
  tickers: string[];
  metrics: MetricSelection[];
  range: ChartRange;
  frequency: ChartFrequency;
  startAtZero: boolean;
  showLabels: boolean;
  normalizePct: boolean;
}

export interface SavedChartRow {
  id: string;
  name: string;
  config_json: ChartConfig;
  is_default: boolean;
  updated_at?: string;
}

interface QuickStock {
  ticker: string;
  name: string;
  status: string;
}

const DEFAULT_CONFIG: ChartConfig = {
  tickers: ["GOOGL"],
  metrics: [
    { key: "price_close", chartType: "line", color: "#3b82f6" },
    { key: "roic", chartType: "line", color: "#10b981" },
    { key: "operating_margin", chartType: "line", color: "#84cc16" },
    { key: "fcf_yield", chartType: "line", color: "#f97316" },
  ],
  range: "5Y",
  frequency: "daily",
  startAtZero: false,
  showLabels: false,
  normalizePct: false,
};

const RANGES: ChartRange[] = ["6M", "1Y", "3Y", "5Y", "10Y", "MAX"];
const FREQUENCIES: { value: ChartFrequency; label: string }[] = [
  { value: "daily", label: "Daily (일간/주간)" },
  { value: "ttm", label: "TTM (최근 12개월)" },
  { value: "quarterly", label: "분기 (Quarters)" },
  { value: "annual", label: "연간 (Fiscal Years)" },
];

export function MultiMetricCharts({
  initialSavedCharts,
  quickStocks,
}: {
  initialSavedCharts: SavedChartRow[];
  quickStocks: QuickStock[];
}) {
  const searchParams = useSearchParams();
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const [savedCharts, setSavedCharts] =
    useState<SavedChartRow[]>(initialSavedCharts);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(() => {
    const def =
      initialSavedCharts.find((c) => c.name === "4지표 비교") ??
      initialSavedCharts.find((c) => c.is_default) ??
      initialSavedCharts[0];
    return def?.id ?? null;
  });

  const [config, setConfig] = useState<ChartConfig>(() => {
    const presetParam = searchParams.get("preset");
    const tickerParam = searchParams.get("ticker");
    const found =
      (presetParam
        ? initialSavedCharts.find((c) => c.name === presetParam)
        : null) ??
      initialSavedCharts.find((c) => c.name === "4지표 비교") ??
      initialSavedCharts.find((c) => c.is_default) ??
      initialSavedCharts[0];

    const base: ChartConfig = found?.config_json
      ? { ...DEFAULT_CONFIG, ...found.config_json }
      : { ...DEFAULT_CONFIG };

    if (tickerParam) {
      const cleaned = tickerParam
        .split(",")
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);
      if (cleaned.length > 0) base.tickers = cleaned;
    }
    return base;
  });

  // Series data state
  const [points, setPoints] = useState<
    Array<Record<string, string | number | null>>
  >([]);
  const [sources, setSources] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // UI state
  const [tickerInput, setTickerInput] = useState("");
  const [showTickerDropdown, setShowTickerDropdown] = useState(false);
  const [metricSearch, setMetricSearch] = useState("");
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    인기: true,
    밸류에이션: true,
    "수익성 · 효율": true,
  });
  const [showSidebar, setShowSidebar] = useState(true);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [tablePage, setTablePage] = useState(1);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  // Fetch series whenever tickers, metric keys, range, or frequency change
  const tickersKey = config.tickers.join(",");
  const metricsKey = config.metrics.map((m) => m.key).join(",");

  const fetchSeries = useCallback(async () => {
    if (!tickersKey || !metricsKey) {
      setPoints([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        tickers: tickersKey,
        metrics: metricsKey,
        range: config.range,
        frequency: config.frequency,
      });
      const res = await fetch(`/api/charts/series?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "데이터를 불러오지 못했습니다.");
        setPoints([]);
      } else {
        setPoints(Array.isArray(json.points) ? json.points : []);
        setSources(json.sources ?? {});
        setTablePage(1);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "네트워크 오류");
    } finally {
      setLoading(false);
    }
  }, [tickersKey, metricsKey, config.range, config.frequency]);

  useEffect(() => {
    fetchSeries();
  }, [fetchSeries]);

  // Build series descriptors (ticker x metric)
  const seriesList = useMemo(() => {
    const out: Array<{
      dataKey: string;
      ticker: string;
      metricKey: string;
      label: string;
      shortLabel: string;
      unit: MetricUnit;
      chartType: "line" | "bar";
      color: string;
      axis: "left" | "right";
    }> = [];

    // Determine default left/right axis by unit:
    // If there are both % metrics and non-% metrics (e.g., 4지표 비교: price_close + ROIC + OpMargin + FCF Yield),
    // put % on left axis and price/other on right axis (matching InvestingPro layout!).
    const unitsPresent = Array.from(
      new Set(
        config.metrics
          .map((m) => CHART_METRIC_MAP.get(m.key)?.unit)
          .filter(Boolean)
      )
    ) as MetricUnit[];
    const hasPctAndOther =
      unitsPresent.includes("pct") && unitsPresent.length > 1;
    const primaryUnit = hasPctAndOther ? "pct" : unitsPresent[0] ?? "pct";

    let colorIdx = 0;
    const multiTicker = config.tickers.length > 1;
    const multiMetric = config.metrics.length > 1;

    for (const t of config.tickers) {
      for (const m of config.metrics) {
        const def = CHART_METRIC_MAP.get(m.key);
        if (!def) continue;
        const autoAxis: "left" | "right" =
          def.unit === primaryUnit ? "left" : "right";
        const axis = m.axis ?? autoAxis;
        const color =
          multiTicker
            ? CHART_SERIES_COLORS[colorIdx % CHART_SERIES_COLORS.length]
            : m.color ??
              CHART_SERIES_COLORS[colorIdx % CHART_SERIES_COLORS.length];
        colorIdx++;

        out.push({
          dataKey: `${t}__${m.key}`,
          ticker: t,
          metricKey: m.key,
          label: multiTicker ? `${t} · ${def.shortLabel}` : def.label,
          shortLabel: multiTicker ? `${t} ${def.shortLabel}` : def.shortLabel,
          unit: def.unit,
          chartType: m.chartType,
          color,
          axis: config.normalizePct ? "left" : axis,
        });
      }
    }
    return out;
  }, [config.tickers, config.metrics, config.normalizePct]);

  // Normalize to % change from first valid point if normalizePct is enabled
  const chartData = useMemo(() => {
    if (!config.normalizePct) return points;
    const baselines = new Map<string, number>();
    for (const pt of points) {
      for (const s of seriesList) {
        if (baselines.has(s.dataKey)) continue;
        const v = pt[s.dataKey];
        if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) > 1e-6) {
          baselines.set(s.dataKey, v);
        }
      }
    }
    return points.map((pt) => {
      const next: Record<string, string | number | null> = {
        date: pt.date,
        label: pt.label,
      };
      for (const s of seriesList) {
        const v = pt[s.dataKey];
        const base = baselines.get(s.dataKey);
        if (typeof v === "number" && base != null) {
          next[s.dataKey] = Number((((v - base) / Math.abs(base)) * 100).toFixed(2));
        } else {
          next[s.dataKey] = null;
        }
      }
      return next;
    });
  }, [points, seriesList, config.normalizePct]);

  const leftSeries = seriesList.filter((s) => s.axis === "left");
  const rightSeries = seriesList.filter((s) => s.axis === "right");
  const leftUnit: MetricUnit | "indexed_pct" = config.normalizePct
    ? "indexed_pct"
    : leftSeries[0]?.unit ?? "pct";
  const rightUnit: MetricUnit | "indexed_pct" =
    rightSeries[0]?.unit ?? "price";

  // Latest values per series
  const latestValues = useMemo(() => {
    const out = new Map<string, number | null>();
    for (const s of seriesList) {
      let latest: number | null = null;
      for (let i = chartData.length - 1; i >= 0; i--) {
        const v = chartData[i][s.dataKey];
        if (typeof v === "number" && Number.isFinite(v)) {
          latest = v;
          break;
        }
      }
      out.set(s.dataKey, latest);
    }
    return out;
  }, [chartData, seriesList]);

  // Actions
  function applySavedChart(row: SavedChartRow) {
    setActiveSavedId(row.id);
    setConfig({ ...DEFAULT_CONFIG, ...row.config_json });
  }

  function addTicker(raw: string) {
    const sym = raw.trim().toUpperCase();
    if (!sym) return;
    setConfig((prev) => {
      if (prev.tickers.includes(sym)) return prev;
      if (prev.tickers.length >= 6) {
        showToast("최대 6개 종목까지 동시 비교할 수 있습니다.");
        return prev;
      }
      return { ...prev, tickers: [...prev.tickers, sym] };
    });
    setTickerInput("");
    setShowTickerDropdown(false);
  }

  function toggleHoldingChip(sym: string) {
    const upper = sym.toUpperCase();
    setConfig((prev) => {
      if (prev.tickers.includes(upper)) {
        if (prev.tickers.length <= 1) {
          showToast("최소 1개 종목은 유지해야 합니다. 다른 종목을 추가한 뒤 지울 수 있어요.");
          return prev;
        }
        return { ...prev, tickers: prev.tickers.filter((t) => t !== upper) };
      }
      if (prev.tickers.length >= 6) {
        showToast("최대 6개 종목까지 동시 비교할 수 있습니다.");
        return prev;
      }
      return { ...prev, tickers: [...prev.tickers, upper] };
    });
  }

  function keepOnlyTicker(sym: string) {
    setConfig((prev) => ({ ...prev, tickers: [sym.toUpperCase()] }));
  }

  function removeTicker(sym: string) {
    setConfig((prev) => {
      if (prev.tickers.length <= 1) {
        showToast("최소 1개 종목은 남아 있어야 합니다. 새 종목을 먼저 추가해 주세요.");
        return prev;
      }
      return { ...prev, tickers: prev.tickers.filter((t) => t !== sym) };
    });
  }

  function toggleMetric(metricKey: string) {
    setConfig((prev) => {
      const exists = prev.metrics.some((m) => m.key === metricKey);
      if (exists) {
        if (prev.metrics.length <= 1) {
          showToast("최소 1개 지표는 유지해야 합니다.");
          return prev;
        }
        return {
          ...prev,
          metrics: prev.metrics.filter((m) => m.key !== metricKey),
        };
      }
      if (prev.metrics.length >= 8) {
        showToast("최대 8개 지표까지 동시에 표시할 수 있습니다.");
        return prev;
      }
      const def = CHART_METRIC_MAP.get(metricKey);
      const nextColor =
        CHART_SERIES_COLORS[prev.metrics.length % CHART_SERIES_COLORS.length];
      return {
        ...prev,
        metrics: [
          ...prev.metrics,
          {
            key: metricKey,
            chartType: def?.defaultChartType ?? "line",
            color: nextColor,
          },
        ],
      };
    });
  }

  function toggleMetricChartType(metricKey: string) {
    setConfig((prev) => ({
      ...prev,
      metrics: prev.metrics.map((m) =>
        m.key === metricKey
          ? { ...m, chartType: m.chartType === "line" ? "bar" : "line" }
          : m
      ),
    }));
  }

  function toggleMetricAxis(metricKey: string, currentAxis: "left" | "right") {
    setConfig((prev) => ({
      ...prev,
      metrics: prev.metrics.map((m) =>
        m.key === metricKey
          ? { ...m, axis: currentAxis === "left" ? "right" : "left" }
          : m
      ),
    }));
  }

  async function handleSaveChart(asNew: boolean) {
    const active = savedCharts.find((c) => c.id === activeSavedId);
    const targetName = asNew ? saveName.trim() : active?.name ?? saveName.trim();
    if (!targetName) {
      setSaveModalOpen(true);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/charts/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: asNew ? undefined : active?.id,
          name: targetName,
          config_json: config,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || "저장 실패");
      } else if (json.chart) {
        setSavedCharts((prev) => {
          const exists = prev.some((c) => c.id === json.chart.id);
          return exists
            ? prev.map((c) => (c.id === json.chart.id ? json.chart : c))
            : [...prev, json.chart];
        });
        setActiveSavedId(json.chart.id);
        setSaveModalOpen(false);
        setSaveName("");
        showToast(`"${json.chart.name}" 차트를 저장했습니다.`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSaved() {
    if (!activeSavedId) return;
    const active = savedCharts.find((c) => c.id === activeSavedId);
    if (!active) return;
    if (!confirm(`"${active.name}" 저장 차트를 삭제할까요?`)) return;
    const res = await fetch(`/api/charts/saved?id=${activeSavedId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const remaining = savedCharts.filter((c) => c.id !== activeSavedId);
      setSavedCharts(remaining);
      setActiveSavedId(remaining[0]?.id ?? null);
      if (remaining[0]) applySavedChart(remaining[0]);
      showToast(`"${active.name}" 삭제 완료`);
    }
  }

  function handleExportPng() {
    const svg = chartContainerRef.current?.querySelector("svg.recharts-surface");
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement("canvas");
    const rect = svg.getBoundingClientRect();
    canvas.width = Math.max(1000, Math.round(rect.width * 2));
    canvas.height = Math.max(520, Math.round(rect.height * 2));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const isDark = document.documentElement.classList.contains("dark");
    ctx.fillStyle = isDark ? "#0d121d" : "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `tamin-chart-${config.tickers.join("-")}-${config.range}.png`;
      a.click();
    };
    img.src =
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgData);
  }

  function handleExportCsv() {
    if (points.length === 0) return;
    const headers = ["Date", "Label", ...seriesList.map((s) => s.label)];
    const rows = [...points]
      .reverse()
      .map((pt) => [
        pt.date ?? "",
        pt.label ?? "",
        ...seriesList.map((s) => pt[s.dataKey] ?? ""),
      ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tamin-chart-data-${config.tickers.join("-")}.csv`;
    a.click();
  }

  // Filter sidebar metrics
  const filteredByCategory = useMemo(() => {
    const q = metricSearch.trim().toLowerCase();
    const map = new Map<ChartCategory, typeof CHART_METRICS>();
    for (const cat of CHART_CATEGORIES) {
      const items = CHART_METRICS.filter((m) => {
        const inCat = cat === "인기" ? Boolean(m.popular) : m.category === cat;
        if (!inCat) return false;
        if (!q) return true;
        return (
          m.label.toLowerCase().includes(q) ||
          m.shortLabel.toLowerCase().includes(q) ||
          m.key.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
        );
      });
      if (items.length > 0) map.set(cat, items);
    }
    return map;
  }, [metricSearch]);

  // Quick stock suggestions for ticker search
  const tickerSuggestions = useMemo(() => {
    const q = tickerInput.trim().toLowerCase();
    if (!q) return quickStocks.slice(0, 12);
    return quickStocks
      .filter(
        (s) =>
          s.ticker.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [tickerInput, quickStocks]);

  const holdingStocks = useMemo(
    () => quickStocks.filter((s) => s.status === "Holding").slice(0, 16),
    [quickStocks]
  );

  // Supporting Data pagination (newest first)
  const reversedPoints = useMemo(() => [...points].reverse(), [points]);
  const rowsPerPage = 15;
  const totalPages = Math.max(1, Math.ceil(reversedPoints.length / rowsPerPage));
  const pagedPoints = reversedPoints.slice(
    (tablePage - 1) * rowsPerPage,
    tablePage * rowsPerPage
  );

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 px-4 py-2.5 text-sm font-medium shadow-xl">
          {toast}
        </div>
      )}

      {/* Top Header & Saved Chart Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <LineChartIcon className="w-5 h-5 text-emerald-500" />
              멀티 지표 차트
            </h1>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              SEC XBRL + Yahoo 수정주가 ({CHART_METRICS.length}개 지표)
            </span>
          </div>

          {/* Saved chart pills & actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            {savedCharts.map((sc) => {
              const active = sc.id === activeSavedId;
              return (
                <button
                  key={sc.id}
                  onClick={() => applySavedChart(sc)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-emerald-500 text-slate-950 font-semibold"
                      : "bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  {sc.name}
                </button>
              );
            })}

            <button
              onClick={() => handleSaveChart(false)}
              disabled={saving}
              title="현재 차트 덮어쓰기 저장"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              저장
            </button>
            <button
              onClick={() => {
                setSaveName("");
                setSaveModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              새 이름으로 저장
            </button>
            {activeSavedId && (
              <button
                onClick={handleDeleteSaved}
                title="선택된 저장 차트 삭제"
                className="p-1.5 rounded-lg text-xs text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Active Ticker Chips + Multi-Stock Comparison Search */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              비교 종목 ({config.tickers.length}/6):
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {config.tickers.map((t, idx) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        CHART_SERIES_COLORS[idx % CHART_SERIES_COLORS.length],
                    }}
                  />
                  {t}
                  <Link
                    href={`/stocks/${encodeURIComponent(t)}`}
                    title="종목 상세로 이동"
                    className="text-slate-400 hover:text-emerald-500 p-0.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                  <button
                    onClick={() => removeTicker(t)}
                    disabled={config.tickers.length <= 1}
                    title={
                      config.tickers.length <= 1
                        ? "다른 종목을 추가한 뒤 삭제할 수 있습니다"
                        : `${t} 차트에서 제거`
                    }
                    className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-200/80 dark:bg-slate-700/80 text-slate-600 dark:text-slate-200 hover:bg-rose-500 hover:text-white disabled:opacity-30 disabled:hover:bg-slate-200/80 disabled:hover:text-slate-600 cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              {config.tickers.length > 1 && (
                <button
                  onClick={() => keepOnlyTicker(config.tickers[0])}
                  className="px-2 py-1 rounded-lg text-[11px] text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer transition-colors"
                >
                  {config.tickers[0]}만 남기기
                </button>
              )}
            </div>

            <div className="relative">
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1">
                <Plus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <input
                  value={tickerInput}
                  onFocus={() => setShowTickerDropdown(true)}
                  onBlur={() => setTimeout(() => setShowTickerDropdown(false), 180)}
                  onChange={(e) => {
                    setTickerInput(e.target.value);
                    setShowTickerDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && tickerInput.trim()) {
                      e.preventDefault();
                      addTicker(tickerInput);
                    }
                  }}
                  placeholder="종목 추가 비교 (예: MSFT, AAPL 입력 후 Enter)..."
                  className="bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none w-56"
                />
                {tickerInput.trim() && (
                  <button
                    onClick={() => addTicker(tickerInput)}
                    className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 text-[11px] font-semibold hover:bg-emerald-400 cursor-pointer"
                  >
                    + 추가
                  </button>
                )}
              </div>

              {showTickerDropdown && tickerSuggestions.length > 0 && (
                <div className="absolute left-0 top-full mt-1 w-80 max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] shadow-xl z-40 py-1">
                  {tickerSuggestions.map((s) => {
                    const already = config.tickers.includes(s.ticker);
                    return (
                      <div
                        key={s.ticker}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs"
                      >
                        <button
                          onMouseDown={() =>
                            already ? removeTicker(s.ticker) : addTicker(s.ticker)
                          }
                          className="text-left flex-1 truncate cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white mr-1.5">
                            {s.ticker}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {s.name}
                          </span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onMouseDown={() =>
                              already ? removeTicker(s.ticker) : addTicker(s.ticker)
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                              already
                                ? "bg-rose-500/15 text-rose-500 hover:bg-rose-500/25"
                                : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25"
                            }`}
                          >
                            {already ? "제거" : "+ 비교 추가"}
                          </button>
                          <button
                            onMouseDown={() => keepOnlyTicker(s.ticker)}
                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white text-[10px] cursor-pointer"
                          >
                            단독
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Holding quick toggle bar (click to add/remove on same chart!) */}
          {holdingStocks.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 shrink-0">
                보유종목 클릭해 추가/제거:
              </span>
              {holdingStocks.slice(0, 14).map((s) => {
                const active = config.tickers.includes(s.ticker);
                return (
                  <button
                    key={s.ticker}
                    onClick={() => toggleHoldingChip(s.ticker)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                      active
                        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/45"
                        : "bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-transparent"
                    }`}
                  >
                    {active ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Plus className="w-3 h-3 opacity-60" />
                    )}
                    {s.ticker}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Split: Left Metric Picker + Right Chart Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Metric Picker */}
        {showSidebar && (
          <aside className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-3 space-y-2.5 lg:sticky lg:top-20 max-h-[78vh] flex flex-col">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                지표 선택 ({config.metrics.length}/8)
              </span>
              <button
                onClick={() => setShowSidebar(false)}
                className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                접기
              </button>
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                value={metricSearch}
                onChange={(e) => setMetricSearch(e.target.value)}
                placeholder="지표 검색 (ROIC, FCF, EV...)"
                className="bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none w-full"
              />
              {metricSearch && (
                <button
                  onClick={() => setMetricSearch("")}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="overflow-y-auto space-y-1 pr-1 flex-1">
              {CHART_CATEGORIES.map((cat) => {
                const items = filteredByCategory.get(cat);
                if (!items || items.length === 0) return null;
                const isOpen =
                  metricSearch.trim().length > 0 || Boolean(openCategories[cat]);
                return (
                  <div
                    key={cat}
                    className="border-b border-slate-100 dark:border-slate-800/70 pb-1 last:border-b-0"
                  >
                    <button
                      onClick={() =>
                        setOpenCategories((prev) => ({
                          ...prev,
                          [cat]: !prev[cat],
                        }))
                      }
                      className="w-full flex items-center justify-between py-1.5 px-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <span className="flex items-center gap-1">
                        {isOpen ? (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        {cat}
                      </span>
                      <span className="text-[11px] text-slate-400 font-normal">
                        {items.length}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="space-y-0.5 mt-0.5 pl-1">
                        {items.map((m) => {
                          const selected = config.metrics.some(
                            (x) => x.key === m.key
                          );
                          return (
                            <button
                              key={`${cat}-${m.key}`}
                              onClick={() => toggleMetric(m.key)}
                              title={m.description}
                              className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                                selected
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium"
                                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200"
                              }`}
                            >
                              <span className="truncate">{m.label}</span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Right Main Chart + Legend + Supporting Data */}
        <div
          className={`${
            showSidebar ? "lg:col-span-9" : "lg:col-span-12"
          } space-y-4`}
        >
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-4">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!showSidebar && (
                  <button
                    onClick={() => setShowSidebar(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    지표 선택
                  </button>
                )}

                {/* Range pills */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700/80 p-0.5 bg-slate-50 dark:bg-[#0b0f18]">
                  {RANGES.map((r) => (
                    <button
                      key={r}
                      onClick={() => setConfig((p) => ({ ...p, range: r }))}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        config.range === r
                          ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>

                {/* Frequency select */}
                <select
                  value={config.frequency}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      frequency: e.target.value as ChartFrequency,
                    }))
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  {FREQUENCIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Options & Export */}
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={config.startAtZero}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        startAtZero: e.target.checked,
                      }))
                    }
                    className="rounded accent-emerald-500"
                  />
                  0부터 시작
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={config.normalizePct}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        normalizePct: e.target.checked,
                      }))
                    }
                    className="rounded accent-emerald-500"
                  />
                  변화율(%) 비교
                </label>

                <button
                  onClick={fetchSeries}
                  disabled={loading}
                  title="새로고침"
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
                  />
                </button>

                <button
                  onClick={handleExportPng}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  PNG
                </button>
              </div>
            </div>

            {/* Chart Area */}
            <div ref={chartContainerRef} className="w-full h-[430px] relative">
              {loading && (
                <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-[#111622]/70 backdrop-blur-[1px] rounded-xl">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
                    SEC XBRL · 수정주가 시계열 계산 중...
                  </div>
                </div>
              )}

              {error ? (
                <div className="h-full flex items-center justify-center text-sm text-rose-500">
                  {error}
                </div>
              ) : chartData.length === 0 && !loading ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400">
                  표시할 시계열 데이터가 없습니다. 티커 또는 기간을 변경해 보세요.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(148,163,184,0.16)"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      minTickGap={32}
                    />
                    {leftSeries.length > 0 && (
                      <YAxis
                        yAxisId="left"
                        orientation="left"
                        tick={{ fontSize: 11, fill: "#94a3b8" }}
                        domain={
                          config.startAtZero ? [0, "auto"] : ["auto", "auto"]
                        }
                        tickFormatter={(v) => formatAxisTick(Number(v), leftUnit)}
                        width={62}
                      />
                    )}
                    {rightSeries.length > 0 && (
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        tick={{ fontSize: 11, fill: "#60a5fa" }}
                        domain={
                          config.startAtZero ? [0, "auto"] : ["auto", "auto"]
                        }
                        tickFormatter={(v) =>
                          formatAxisTick(Number(v), rightUnit)
                        }
                        width={62}
                      />
                    )}
                    <Tooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload || payload.length === 0)
                          return null;
                        return (
                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0d121d]/95 p-3 shadow-xl text-xs space-y-1.5 backdrop-blur">
                            <div className="font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-1">
                              {label}
                            </div>
                            {seriesList.map((s) => {
                              const entry = payload.find(
                                (p) => p.dataKey === s.dataKey
                              );
                              const val =
                                typeof entry?.value === "number"
                                  ? entry.value
                                  : null;
                              return (
                                <div
                                  key={s.dataKey}
                                  className="flex items-center justify-between gap-4"
                                >
                                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                                    <span
                                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                                      style={{ backgroundColor: s.color }}
                                    />
                                    {s.shortLabel}
                                  </span>
                                  <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                                    {formatChartValue(
                                      val,
                                      config.normalizePct
                                        ? "indexed_pct"
                                        : s.unit
                                    )}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      }}
                    />

                    {seriesList.map((s) =>
                      s.chartType === "bar" ? (
                        <Bar
                          key={s.dataKey}
                          dataKey={s.dataKey}
                          yAxisId={s.axis}
                          fill={s.color}
                          fillOpacity={0.65}
                          radius={[3, 3, 0, 0]}
                          maxBarSize={28}
                          isAnimationActive={false}
                        />
                      ) : (
                        <Line
                          key={s.dataKey}
                          type={
                            config.frequency === "daily" &&
                            !CHART_METRIC_MAP.get(s.metricKey)?.priceDependent
                              ? "stepAfter"
                              : "monotone"
                          }
                          dataKey={s.dataKey}
                          yAxisId={s.axis}
                          stroke={s.color}
                          strokeWidth={2}
                          dot={
                            config.frequency !== "daily" && chartData.length <= 45
                              ? { r: 2.5, fill: s.color }
                              : false
                          }
                          connectNulls
                          isAnimationActive={false}
                        />
                      )
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Interactive Legend Pills (Line/Bar toggle + Left/Right axis toggle + Remove) */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              {seriesList.map((s) => {
                const latest = latestValues.get(s.dataKey);
                return (
                  <div
                    key={s.dataKey}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0b0f18] text-xs"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {s.shortLabel}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatChartValue(
                        latest,
                        config.normalizePct ? "indexed_pct" : s.unit
                      )}
                    </span>

                    {/* Line / Bar toggle */}
                    <button
                      onClick={() => toggleMetricChartType(s.metricKey)}
                      title={
                        s.chartType === "line"
                          ? "막대(Bar)로 전환"
                          : "선(Line)으로 전환"
                      }
                      className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                    >
                      {s.chartType === "line" ? (
                        <LineChartIcon className="w-3.5 h-3.5" />
                      ) : (
                        <BarChart3 className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {/* Left / Right Y-axis toggle */}
                    {!config.normalizePct && (
                      <button
                        onClick={() => toggleMetricAxis(s.metricKey, s.axis)}
                        title="좌/우 Y축 전환"
                        className="px-1 py-0.5 rounded text-[10px] font-semibold bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {s.axis === "left" ? "L축" : "R축"}
                      </button>
                    )}

                    {config.metrics.length > 1 && (
                      <button
                        onClick={() => toggleMetric(s.metricKey)}
                        title="지표 제거"
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {Object.keys(sources).length > 0 && (
              <div className="text-[11px] text-slate-400 flex flex-wrap gap-3">
                {Object.entries(sources).map(([t, src]) => (
                  <span key={t}>
                    {t}: {src}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Supporting Data Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  시계열 원천 데이터 ({config.tickers.join(", ")})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  총 {points.length}개 시점 · 최신순 표시
                </p>
              </div>
              <button
                onClick={handleExportCsv}
                disabled={points.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                CSV 다운로드
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="text-left py-2 pr-3 font-medium">날짜</th>
                    {seriesList.map((s) => (
                      <th
                        key={s.dataKey}
                        className="text-right py-2 px-3 font-medium whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: s.color }}
                          />
                          {s.shortLabel}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedPoints.map((pt, idx) => (
                    <tr
                      key={`${pt.date}-${idx}`}
                      className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-2 pr-3 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {pt.label}
                      </td>
                      {seriesList.map((s) => {
                        const rawVal = pt[s.dataKey];
                        return (
                          <td
                            key={s.dataKey}
                            className="py-2 px-3 text-right tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap"
                          >
                            {formatChartValue(
                              typeof rawVal === "number" ? rawVal : null,
                              s.unit
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                <span>
                  {tablePage} / {totalPages} 페이지
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                    disabled={tablePage <= 1}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    이전
                  </button>
                  <button
                    onClick={() =>
                      setTablePage((p) => Math.min(totalPages, p + 1))
                    }
                    disabled={tablePage >= totalPages}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    다음
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Save As Modal */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              차트 프리셋 저장
            </h3>
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="예: 4지표 비교 (소형주)"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveChart(true);
              }}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setSaveModalOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                취소
              </button>
              <button
                onClick={() => handleSaveChart(true)}
                disabled={saving || !saveName.trim()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                저장
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
