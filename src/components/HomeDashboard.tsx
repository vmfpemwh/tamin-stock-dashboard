"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Gauge,
  HelpCircle,
  Newspaper,
  PieChart as PieChartIcon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
} from "recharts";
import {
  DashboardPayload,
  MacroHistoryPayload,
  NewsItem,
} from "@/lib/types";
import {
  fearGreedMeta,
  formatCurrency,
  formatMultiple,
  formatPct,
  formatRelativeDate,
} from "@/lib/format";
import { MacroChartCard } from "./MacroChartCard";
import { PortfolioReturnChartCard } from "./PortfolioReturnChartCard";
import { HomeSummaryWidgets } from "./HomeSummaryWidgets";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

type HomeSectionId = "portfolio" | "insights" | "macro" | "research_news";

interface HomeWidgetConfig {
  id: HomeSectionId;
  label: string;
  visible: boolean;
}

const DEFAULT_HOME_WIDGETS: HomeWidgetConfig[] = [
  { id: "portfolio", label: "보유 포트폴리오 · 누적 수익률", visible: true },
  { id: "insights", label: "DCF 모델 · 워치리스트 목표가 · 구루 13F", visible: true },
  { id: "macro", label: "매크로 심리 · VIX · 금리", visible: true },
  { id: "research_news", label: "분기 로그 · 리서치 종목 · 뉴스", visible: true },
];

const PIE_COLORS = [
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#ec4899",
  "#14b8a6",
  "#6366f1",
  "#ef4444",
];

function formatCentralTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")} CT`;
}

export function HomeDashboard({ data }: { data: DashboardPayload }) {
  const router = useRouter();
  const { privacyMode, businessOwnerMode } = useDashboardPreferences();
  const [scope, setScope] = useState<"all" | "individual">("all");
  const [showAllHoldings, setShowAllHoldings] = useState(false);
  const [macroHistory, setMacroHistory] = useState<MacroHistoryPayload | null>(null);
  const [macroLoading, setMacroLoading] = useState(true);
  const [autoSyncingFidelity, setAutoSyncingFidelity] = useState(false);
  const [widgets, setWidgets] = useState<HomeWidgetConfig[]>(DEFAULT_HOME_WIDGETS);
  const [editingLayout, setEditingLayout] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tamin-home-widgets");
      if (saved) {
        const parsed = JSON.parse(saved) as HomeWidgetConfig[];
        if (Array.isArray(parsed) && parsed.length === DEFAULT_HOME_WIDGETS.length) {
          setWidgets(parsed);
        }
      }
    } catch {
      // ignore
    }
    fetch("/api/dashboard-layout")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (
          j?.layout?.widgets_json &&
          Array.isArray(j.layout.widgets_json) &&
          j.layout.widgets_json.length === DEFAULT_HOME_WIDGETS.length
        ) {
          setWidgets(j.layout.widgets_json);
        }
      })
      .catch(() => {});
  }, []);

  function saveWidgetLayout(next: HomeWidgetConfig[]) {
    setWidgets(next);
    try {
      localStorage.setItem("tamin-home-widgets", JSON.stringify(next));
    } catch {
      // ignore
    }
    fetch("/api/dashboard-layout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ widgets_json: next }),
    }).catch(() => {});
  }

  function toggleWidgetVisible(id: HomeSectionId) {
    saveWidgetLayout(
      widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w))
    );
  }

  function moveWidget(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    saveWidgetLayout(next);
  }

  const isSectionVisible = (id: HomeSectionId) =>
    widgets.find((w) => w.id === id)?.visible ?? true;
  const sectionOrder = (id: HomeSectionId) => {
    const idx = widgets.findIndex((w) => w.id === id);
    return idx >= 0 ? idx : 99;
  };

  // Auto-sync Fidelity via SnapTrade at most once every 12 hours when dashboard is opened
  useEffect(() => {
    const snapAccs = data.accounts.filter((a) => a.sync_mode === "snaptrade");
    if (snapAccs.length === 0) return;
    const latestSync = snapAccs
      .map((a) => (a.last_synced_at ? new Date(a.last_synced_at).getTime() : 0))
      .reduce((max, t) => Math.max(max, t), 0);
    const staleMs = 12 * 3600 * 1000;
    if (Date.now() - latestSync < staleMs) return;

    const guardKey = `snaptrade_autosync_${new Date().toISOString().slice(0, 10)}`;
    if (typeof window !== "undefined" && sessionStorage.getItem(guardKey)) return;
    if (typeof window !== "undefined") sessionStorage.setItem(guardKey, "1");

    let active = true;
    setAutoSyncingFidelity(true);
    fetch("/api/accounts/snaptrade/sync", { method: "POST" })
      .then((res) => {
        if (res.ok && active) {
          router.refresh();
        }
      })
      .catch(() => {
        // ignore silent background sync errors
      })
      .finally(() => {
        if (active) setAutoSyncingFidelity(false);
      });

    return () => {
      active = false;
    };
  }, [data.accounts, router]);

  // News search state
  const [newsList, setNewsList] = useState<NewsItem[]>(data.news);
  const [newsTicker, setNewsTicker] = useState<string>("ALL");
  const [newsSearchInput, setNewsSearchInput] = useState("");
  const [newsSearching, setNewsSearching] = useState(false);
  const [newsSearchStatus, setNewsSearchStatus] = useState("");

  useEffect(() => {
    let active = true;
    async function loadMacro() {
      setMacroLoading(true);
      try {
        const res = await fetch("/api/macro");
        if (res.ok && active) {
          const payload = (await res.json()) as MacroHistoryPayload;
          setMacroHistory(payload);
        }
      } finally {
        if (active) setMacroLoading(false);
      }
    }
    void loadMacro();
    return () => {
      active = false;
    };
  }, []);

  async function refreshMacro() {
    setMacroLoading(true);
    try {
      const res = await fetch("/api/macro?refresh=1");
      if (res.ok) setMacroHistory(await res.json());
    } finally {
      setMacroLoading(false);
    }
  }

  const macro = macroHistory?.snapshot ?? data.macro;
  const fgMeta = fearGreedMeta(macro?.fear_greed_score ?? null);
  const vixAlert =
    macro?.vix_close != null &&
    macro.vix_close >= data.settings.vix_alert_threshold;
  const fgBuyZone =
    macro?.fear_greed_score != null &&
    macro.fear_greed_score <= data.settings.fear_greed_buy_zone;

  const holdingStocks = useMemo(
    () => data.stocks.filter((s) => s.status === "Holding"),
    [data.stocks]
  );
  const researchStocks = useMemo(
    () => data.stocks.filter((s) => s.status === "In Research"),
    [data.stocks]
  );

  // Aggregate synced brokerage holdings by scope
  const scopedHoldings = useMemo(() => {
    const base =
      scope === "individual"
        ? data.holdings.filter(
            (h) => h.account_type === "individual" || h.account_type === "ira"
          )
        : data.holdings;
    const byTicker = new Map<
      string,
      {
        ticker: string;
        name: string;
        value: number;
        costTotal: number;
        shares: number;
        brokers: Set<string>;
      }
    >();
    for (const h of base) {
      const key = h.ticker.toUpperCase();
      const prev = byTicker.get(key);
      const costPart = h.avg_cost != null ? h.avg_cost * h.shares : 0;
      const label = h.account_name || h.broker_name;
      if (prev) {
        prev.value += h.market_value;
        prev.costTotal += costPart;
        prev.shares += h.shares;
        prev.brokers.add(label);
      } else {
        byTicker.set(key, {
          ticker: key,
          name: h.name,
          value: h.market_value,
          costTotal: costPart,
          shares: h.shares,
          brokers: new Set([label]),
        });
      }
    }
    const list = Array.from(byTicker.values()).sort((a, b) => b.value - a.value);
    const total = list.reduce((acc, x) => acc + x.value, 0);
    return { list, total };
  }, [data.holdings, scope]);

  // Pie chart data: real weights when accounts synced, else equal-weight preview of Holding stocks
  const pieData = useMemo(() => {
    if (scopedHoldings.list.length > 0 && scopedHoldings.total > 0) {
      return {
        isLive: true,
        items: scopedHoldings.list.map((h) => ({
          name: h.ticker,
          value: Number(((h.value / scopedHoldings.total) * 100).toFixed(1)),
          amount: h.value,
        })),
      };
    }
    if (holdingStocks.length > 0) {
      const eq = Number((100 / holdingStocks.length).toFixed(1));
      return {
        isLive: false,
        items: holdingStocks.map((s) => ({
          name: s.ticker,
          value: eq,
          amount: 0,
        })),
      };
    }
    return { isLive: false, items: [] };
  }, [scopedHoldings, holdingStocks]);

  const newsTickers = useMemo(() => {
    const set = new Set<string>();
    for (const n of newsList) set.add(n.ticker);
    return ["ALL", ...Array.from(set)];
  }, [newsList]);

  const filteredNews = useMemo(() => {
    const q = newsSearchInput.trim().toLowerCase();
    return newsList
      .filter((n) => {
        if (newsTicker !== "ALL" && n.ticker !== newsTicker) return false;
        if (q) {
          const hay = `${n.ticker} ${n.title} ${n.summary}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 20);
  }, [newsList, newsTicker, newsSearchInput]);

  async function handleSearchNewsTicker(e: React.FormEvent) {
    e.preventDefault();
    const raw = newsSearchInput.trim();
    if (!raw) {
      setNewsTicker("ALL");
      setNewsSearchStatus("");
      return;
    }
    const label = raw.toUpperCase();
    setNewsSearching(true);
    setNewsSearchStatus("");
    try {
      const res = await fetch(`/api/news?q=${encodeURIComponent(raw)}&limit=12`);
      if (res.ok) {
        const { items } = (await res.json()) as { items: NewsItem[] };
        if (items.length > 0) {
          setNewsList((prev) => {
            const seen = new Set(items.map((x) => x.url));
            return [...items, ...prev.filter((x) => !seen.has(x.url))].sort((a, b) =>
              b.published_at.localeCompare(a.published_at)
            );
          });
          setNewsTicker(label);
          setNewsSearchInput("");
          setNewsSearchStatus(`"${raw}" 최신 뉴스 ${items.length}건을 불러왔습니다.`);
        } else {
          setNewsSearchStatus(`"${raw}"에 대한 뉴스를 찾지 못했습니다.`);
        }
      }
    } finally {
      setNewsSearching(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Custom Home Dashboard Editor Bar (Personalize Modules) */}
      <div className="flex flex-wrap items-center justify-between gap-2 -mb-2">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          나만의 투자 대시보드 · 위젯 순서와 표시 여부를 자유롭게 편집할 수 있습니다.
        </div>
        <button
          onClick={() => setEditingLayout((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
            editingLayout
              ? "bg-emerald-500 text-slate-950 border-emerald-500 font-semibold"
              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {editingLayout ? "편집 완료" : "대시보드 편집"}
        </button>
      </div>

      {editingLayout && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              홈 위젯 표시 및 순서 설정 (자동 저장)
            </span>
            <button
              onClick={() => saveWidgetLayout(DEFAULT_HOME_WIDGETS)}
              className="text-[11px] text-slate-500 hover:text-emerald-500 underline cursor-pointer"
            >
              기본 배치로 복원
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {widgets.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              >
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={w.visible}
                    onChange={() => toggleWidgetVisible(w.id)}
                    className="accent-emerald-500"
                  />
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {w.label}
                  </span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => moveWidget(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => moveWidget(idx, 1)}
                    disabled={idx === widgets.length - 1}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. TOP: Portfolio + Cumulative Return + Donut Pie Chart + Top 10 Holdings */}
      {isSectionVisible("portfolio") && (
      <section
        style={{ order: sectionOrder("portfolio") }}
        className="rounded-xl border card-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              보유 포트폴리오 &amp; 종목 비중
            </h2>
            {autoSyncingFidelity && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Fidelity 자동 동기화 중...
              </span>
            )}
            <span className="text-xs text-slate-500">
              (리서치 상한 {data.settings.research_max_weight_pct}% / 집중 기준{" "}
              {data.settings.conviction_target_weight_pct}%)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700/80 subtle-surface p-0.5 text-xs">
              <button
                onClick={() => setScope("all")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  scope === "all"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                전체 (개별주 + 401k)
              </button>
              <button
                onClick={() => setScope("individual")}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  scope === "individual"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium shadow-xs"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                개별주 (Fidelity)
              </button>
            </div>
            <Link
              href="/portfolios?tab=accounts"
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 text-slate-700 dark:text-slate-300"
            >
              계좌 연동 · CSV
            </Link>
          </div>
        </div>

        {/* Cumulative Portfolio Return Chart (VIX-style, TWR + Pre-2022 LTCG Harvesting Cost Basis) */}
        <div className="mb-5">
          <PortfolioReturnChartCard />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Pie Chart Column */}
          <div className="lg:col-span-4 rounded-xl border subtle-surface p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <PieChartIcon className="w-3.5 h-3.5 text-emerald-500" />
                종목 비중 파이차트
              </span>
              <span className="text-[10px] text-slate-500">
                {pieData.isLive ? "실제 평가액 기준" : "Holding 균등 프리뷰"}
              </span>
            </div>

            {pieData.items.length > 0 ? (
              <div className="flex items-center gap-3">
                <div className="h-44 w-44 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData.items}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={42}
                        outerRadius={72}
                        paddingAngle={2}
                        isAnimationActive={false}
                      >
                        {pieData.items.map((entry, index) => (
                          <Cell
                            key={entry.name}
                            fill={PIE_COLORS[index % PIE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: "var(--bg-card)",
                          borderColor: "var(--border-card)",
                          borderRadius: "8px",
                          fontSize: "12px",
                          color: "var(--text-main)",
                        }}
                        formatter={(val) => [`${val}%`, "비중"]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex-1 space-y-1.5 min-w-0">
                  {pieData.items.slice(0, 7).map((item, idx) => (
                    <Link
                      key={item.name}
                      href={`/stocks/${item.name}`}
                      className="flex items-center justify-between text-xs hover:underline"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              PIE_COLORS[idx % PIE_COLORS.length],
                          }}
                        />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {item.name}
                        </span>
                      </span>
                      <span className="tabular-nums text-slate-600 dark:text-slate-400">
                        {item.value}%
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                보유 종목이 없습니다.
              </p>
            )}
          </div>

          {/* Holding Cards / Bars Column (Top 10 default + Collapse/Expand rest) */}
          <div className="lg:col-span-8">
            {scopedHoldings.list.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800/80">
                  <div className="flex items-baseline gap-3">
                    <span className="text-xs text-slate-500">총 평가액</span>
                    <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {privacyMode ? "••••" : formatCurrency(scopedHoldings.total)}
                    </span>
                    <span className="text-xs text-slate-500">
                      {scopedHoldings.list.length}개 종목
                    </span>
                  </div>
                  {scopedHoldings.list.length > 10 && (
                    <span className="text-[11px] text-slate-400">
                      {showAllHoldings
                        ? `전체 ${scopedHoldings.list.length}개 표시 중`
                        : "상위 10개 표시 중"}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(showAllHoldings
                    ? scopedHoldings.list
                    : scopedHoldings.list.slice(0, 10)
                  ).map((item) => {
                    const weight =
                      scopedHoldings.total > 0
                        ? (item.value / scopedHoldings.total) * 100
                        : 0;
                    const overMax = weight > data.settings.max_single_weight_pct;
                    const overConviction =
                      weight >= data.settings.conviction_target_weight_pct;
                    return (
                      <Link
                        key={item.ticker}
                        href={`/stocks/${item.ticker}`}
                        className="block rounded-lg border subtle-surface p-3 hover:border-emerald-500/40 transition-colors"
                      >
                        <div className="flex items-center justify-between text-sm mb-1.5">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {item.ticker}
                          </span>
                          <span className="tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                            {weight.toFixed(1)}% ({privacyMode ? "••••" : formatCurrency(item.value)})
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              overMax
                                ? "bg-rose-500"
                                : overConviction
                                ? "bg-amber-400"
                                : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.min(100, weight * 2.5)}%` }}
                          />
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="truncate">
                            {item.shares > 0 && item.costTotal > 0 ? (
                              <>
                                평단 ${(item.costTotal / item.shares).toFixed(2)}{" "}
                                <strong
                                  className={
                                    item.value >= item.costTotal
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }
                                >
                                  ({item.value >= item.costTotal ? "+" : ""}
                                  {(
                                    ((item.value - item.costTotal) /
                                      item.costTotal) *
                                    100
                                  ).toFixed(1)}
                                  %)
                                </strong>
                              </>
                            ) : (
                              Array.from(item.brokers).join(", ")
                            )}
                          </span>
                          <span className="shrink-0">
                            {overMax
                              ? "최대 비중 초과"
                              : overConviction
                              ? "18% 도달 (한달 멈춤 점검)"
                              : weight <= data.settings.research_max_weight_pct
                              ? "리서치 구간 (<=3%)"
                              : "매집 구간"}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>

                {scopedHoldings.list.length > 10 && (
                  <button
                    onClick={() => setShowAllHoldings((v) => !v)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface hover:border-emerald-500/40 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer transition-colors"
                  >
                    {showAllHoldings ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        Top 10만 보기 (접기)
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        나머지 {scopedHoldings.list.length - 10}개 종목 펼치기
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  계좌 수량 연동 전에는 Holding 상태 종목({holdingStocks.length}
                  개)을 균등 비중 프리뷰로 표시합니다. 계좌·원칙 탭에서 CSV
                  업로드 또는 SnapTrade 연동 시 실제 비중과 평가액으로 자동
                  전환됩니다.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {holdingStocks.map((st) => (
                    <Link
                      key={st.ticker}
                      href={`/stocks/${st.ticker}`}
                      className="rounded-lg border subtle-surface p-3.5 hover:border-emerald-500/40 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {st.ticker}
                          </span>
                          <span className="text-xs text-slate-500 ml-1.5">
                            {st.name}
                          </span>
                        </div>
                        <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrency(st.metrics?.price)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-200 dark:border-slate-800/80">
                        <div>
                          <div className="text-[10px] text-slate-500">ROIC</div>
                          <div className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                            {formatPct(st.metrics?.roic)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">
                            FCF Yield
                          </div>
                          <div className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                            {formatPct(st.metrics?.fcf_yield)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">
                            Fwd P/E
                          </div>
                          <div className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                            {formatMultiple(st.metrics?.forward_pe)}
                          </div>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
      )}

      {/* 1.5 NEW: Valuation Models Top 5 + Watchlist Targets + Superinvestor 13F Consensus */}
      {isSectionVisible("insights") && (
        <div style={{ order: sectionOrder("insights") }}>
          <HomeSummaryWidgets />
        </div>
      )}

      {/* 2. BELOW PORTFOLIO: Compact Side-by-Side Macro Section (Fear & Greed + VIX + S&P 500 + US 10Y) */}
      {isSectionVisible("macro") && (
      <section style={{ order: sectionOrder("macro") }} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              매크로 심리 &amp; 금리 지표
            </h2>
            {(fgBuyZone || vixAlert) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                퀄리티 분할매수 점검 구간
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums">
              조회:{" "}
              {macro?.fetched_at
                ? formatCentralTimestamp(macro.fetched_at)
                : data.cache_updated_at
                ? formatRelativeDate(data.cache_updated_at)
                : "불러오는 중"}
            </span>
            <button
              onClick={() => void refreshMacro()}
              disabled={macroLoading}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${macroLoading ? "animate-spin" : ""}`}
              />
              새로고침
            </button>
          </div>
        </div>

        {/* Compact Side-by-Side Interactive Charts: CNN Fear & Greed + VIX */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <MacroChartCard
            title="CNN 공포·탐욕 지수 (Fear & Greed)"
            currentValue={macro?.fear_greed_score ?? null}
            badgeText={fgMeta.label.split(" (")[0]}
            badgeClass={`${fgMeta.bg} ${fgMeta.color}`}
            series={macroHistory?.fear_greed_series ?? []}
            referenceValue={data.settings.fear_greed_buy_zone}
            referenceLabel={`매수기준 ${data.settings.fear_greed_buy_zone}`}
            sourceLabel={
              macroHistory?.sources?.fear_greed ||
              "CNN Business (Fear & Greed API)"
            }
            updatedAtLabel={
              macroHistory?.updated_timestamps?.fear_greed
                ? `갱신 ${formatCentralTimestamp(
                    macroHistory.updated_timestamps.fear_greed
                  )}`
                : undefined
            }
            compact={true}
            loading={macroLoading}
          />
          <MacroChartCard
            title="CBOE VIX 변동성 지수"
            currentValue={macro?.vix_close ?? null}
            badgeText={
              vixAlert
                ? `경계선(${data.settings.vix_alert_threshold}) 돌파`
                : `경계선 ${data.settings.vix_alert_threshold}`
            }
            badgeClass={
              vixAlert
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
            }
            series={macroHistory?.vix_series ?? []}
            referenceValue={data.settings.vix_alert_threshold}
            referenceLabel={`경계 ${data.settings.vix_alert_threshold}`}
            sourceLabel={
              macroHistory?.sources?.vix ||
              "CBOE Global Markets (VIX Official History)"
            }
            updatedAtLabel={
              macroHistory?.updated_timestamps?.vix
                ? `갱신 ${formatCentralTimestamp(
                    macroHistory.updated_timestamps.vix
                  )}`
                : macroHistory?.updated_timestamps?.vix_trade_date
                ? `${macroHistory.updated_timestamps.vix_trade_date} 종가`
                : undefined
            }
            invertDeltaColor={true}
            compact={true}
            loading={macroLoading}
          />
        </div>

        {/* Compact S&P 500 + US 10Y Treasury Yield */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border card-surface px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                S&amp;P 500
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {macro?.sp500_close != null
                    ? macro.sp500_close.toLocaleString("en-US", {
                        maximumFractionDigits: 1,
                      })
                    : "-"}
                </span>
                {macro?.sp500_change_pct != null && (
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      macro.sp500_change_pct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {formatPct(macro.sp500_change_pct, true)}
                  </span>
                )}
              </div>
            </div>
            <span className="text-[11px] text-slate-400">미국 대형주 기준</span>
          </div>

          <div className="rounded-xl border card-surface px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-sky-500" />
                미국채 10년물 금리 (US 10Y)
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {macro?.us10y_yield != null
                    ? `${macro.us10y_yield.toFixed(2)}%`
                    : macroLoading
                    ? "조회 중..."
                    : "-"}
                </span>
                {macro?.us10y_change_bps != null && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    ({macro.us10y_change_bps >= 0 ? "+" : ""}
                    {macro.us10y_change_bps.toFixed(1)} bps)
                  </span>
                )}
              </div>
            </div>
            <span className="text-[11px] text-slate-400">
              미국 재무부 공식 일간 금리
            </span>
          </div>
        </div>
      </section>
      )}

      {/* 3. Bottom 2-Column: Quarterly Log & In Research + Searchable News */}
      {isSectionVisible("research_news") && (
      <div
        style={{ order: sectionOrder("research_news") }}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6"
      >
        <section className="lg:col-span-7 space-y-5">
          {/* Quarterly Log */}
          <div className="rounded-xl border card-surface p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  분기 10-Q · 어닝콜 투자논거 대조 로그
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                {data.quarterly_updates.length}건 저장됨
              </span>
            </div>

            {data.quarterly_updates.length > 0 ? (
              <div className="space-y-2.5">
                {data.quarterly_updates.slice(0, 5).map((u) => (
                  <Link
                    key={u.id}
                    href={`/stocks/${u.ticker}`}
                    className="block rounded-lg border subtle-surface p-3.5 hover:border-emerald-500/40 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {u.ticker}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {u.period} {u.doc_type}
                        </span>
                      </div>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                        논거 {u.thesis_impact_json?.verdict || "유지"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 whitespace-pre-line">
                      {u.core_summary_md}
                    </p>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 subtle-surface p-4 text-xs text-slate-500 dark:text-slate-400">
                아직 저장된 분기 요약이 없습니다. 종목 페이지의{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  분기 10-Q · 어닝콜
                </strong>{" "}
                탭에서 원문을 등록하면 내 투자논거(Trust / Worry / Watch)와
                대조해 핵심 사실만 저장합니다.
              </div>
            )}
          </div>

          {/* Active Research */}
          <div className="rounded-xl border card-surface p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                현재 리서치 중인 종목 ({researchStocks.length})
              </h2>
              <Link
                href="/stocks"
                className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                전체 {data.stocks.length}개 보기
              </Link>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {researchStocks.map((st) => {
                const openTodos = st.todos.filter((t) => !t.is_done).length;
                const openQs = st.questions.filter(
                  (q) => q.status !== "answered"
                ).length;
                return (
                  <Link
                    key={st.ticker}
                    href={`/stocks/${st.ticker}`}
                    className="flex items-center justify-between py-3 hover:bg-slate-100/70 dark:hover:bg-slate-800/30 px-2 -mx-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {st.ticker}
                        </span>
                        <span className="text-xs text-slate-500 truncate">
                          {st.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />할 일 {openTodos}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <HelpCircle className="w-3 h-3" />
                          질문 {openQs}
                        </span>
                        <span>ROIC {formatPct(st.metrics?.roic)}</span>
                        <span>FCF {formatPct(st.metrics?.fcf_yield)}</span>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {businessOwnerMode ? "—" : formatCurrency(st.metrics?.price)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        EV/EBIT {businessOwnerMode ? "—" : formatMultiple(st.metrics?.ev_ebit)}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Searchable Holdings & Any-Ticker News Feed */}
        <section className="lg:col-span-5 rounded-xl border card-surface p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                종목 뉴스 창
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              {filteredNews.length}건
            </span>
          </div>

          {/* Search box (filters existing news + fetches ANY ticker or company name like LVMH) */}
          <form onSubmit={handleSearchNewsTicker} className="flex gap-1.5 mb-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                value={newsSearchInput}
                onChange={(e) => setNewsSearchInput(e.target.value)}
                placeholder="티커나 기업명 (예: LVMH, ADBE, COST) 입력 후 엔터..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={newsSearching}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
            >
              {newsSearching ? "조회 중" : "검색"}
            </button>
          </form>
          {newsSearchStatus && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mb-2">
              {newsSearchStatus}
            </p>
          )}

          {/* Ticker pills */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {newsTickers.map((tk) => (
              <button
                key={tk}
                onClick={() => {
                  setNewsTicker(tk);
                  setNewsSearchStatus("");
                  setNewsSearchInput("");
                }}
                className={`px-2 py-0.5 rounded-md text-xs cursor-pointer transition-colors ${
                  newsTicker === tk
                    ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40"
                    : "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent"
                }`}
              >
                {tk === "ALL" ? "전체" : tk}
              </button>
            ))}
          </div>

          <div className="space-y-2.5 overflow-y-auto max-h-[560px] pr-1">
            {filteredNews.length > 0 ? (
              filteredNews.map((item, idx) => (
                <a
                  key={`${item.url}-${idx}`}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-lg border subtle-surface p-3 hover:border-emerald-500/40 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                      {item.ticker}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {item.source} · {formatRelativeDate(item.published_at)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-medium text-slate-800 dark:text-slate-200 group-hover:text-emerald-600 dark:group-hover:text-white leading-snug">
                      {item.title}
                    </h3>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-500 shrink-0 mt-0.5" />
                  </div>
                </a>
              ))
            ) : (
              <p className="text-xs text-slate-500 py-6 text-center">
                일치하는 뉴스가 없습니다. 위 검색창에 티커(예: ADBE)를 입력하고
                엔터를 누르면 즉시 가져옵니다.
              </p>
            )}
          </div>
        </section>
      </div>
      )}
    </div>
  );
}
