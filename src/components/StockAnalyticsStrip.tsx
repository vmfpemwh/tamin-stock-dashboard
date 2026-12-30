"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  RefreshCw,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FiveYearMetricPoint } from "@/lib/types";
import { FiveYearFinancialCharts } from "./FiveYearFinancialCharts";
import { formatCurrency } from "@/lib/format";

type PanelKey = "financials" | "insider" | "institutional";
type InsiderRange = "YTD" | "1Y" | "3Y" | "5Y" | "10Y" | "ALL";
type SharesRange = "3Y" | "5Y" | "10Y" | "ALL";

interface WindowSummary {
  key: string;
  label: string;
  days: number | null;
  buy10b5Shares: number;
  buyOtherShares: number;
  sell10b5Shares: number;
  sellOtherShares: number;
  buyTotalShares: number;
  sellTotalShares: number;
  buyCount: number;
  sellCount: number;
  buyValue: number;
  sellValue: number;
}

interface MonthlyInsiderPoint {
  month: string;
  price: number | null;
  buy10b5Shares: number;
  buyOtherShares: number;
  sell10b5Shares: number;
  sellOtherShares: number;
  buy10b5Count: number;
  buyOtherCount: number;
  sell10b5Count: number;
  sellOtherCount: number;
  buyValue: number;
  sellValue: number;
}

interface InsiderTxRow {
  id: string;
  filingDate: string;
  date: string;
  filerName: string;
  filerRelation: string;
  code: string;
  action: "Buy" | "Sale" | "Grant" | "Other";
  is10b5One: boolean;
  shares: number;
  sharesBefore: number | null;
  sharesOwnedAfter: number | null;
  ownershipType: "Direct" | "Indirect" | "";
  ownershipNote: string;
  tradePct: number | null;
  isNewPosition: boolean;
  price: number | null;
  priceChangePct: number | null;
  value: number;
  secUrl: string;
}

interface OwnershipPayload {
  ticker: string;
  currentPrice?: number | null;
  source?: string;
  error?: string;
  meta: {
    cik: string | null;
    totalForm4Available: number;
    parsedForm4Count: number;
    hasMoreForm4: boolean;
    oldestTxDate: string | null;
    newestTxDate: string | null;
    oldestOpenMarketDate: string | null;
    splitsCount: number;
    has3SpreadKey?: boolean;
    updatedAt: string;
    fromCache: boolean;
  } | null;
  breakdown: {
    insidersPct: number | null;
    institutionsPct: number | null;
    institutionsFloatPct: number | null;
    institutionsCount: number | null;
    netInstBuyingPct: number | null;
  } | null;
  windows: WindowSummary[];
  monthlySeries: MonthlyInsiderPoint[];
  transactions: InsiderTxRow[];
  sharesHistory: Array<{
    date: string;
    sharesM: number;
    rawSharesM: number;
  }>;
  instHistory: Array<{
    date: string;
    pct: number;
    sharesM: number | null;
    source: string;
  }>;
  beneficialOwners?: Array<{
    filingId: string;
    name: string;
    personType: string;
    scheduleType: "13D" | "13G";
    formType: string;
    eventDate: string;
    filedDate: string;
    shares: number;
    pct: number;
    prevPct: number | null;
    sourceUrl: string;
  }>;
  topInstitutions: Array<{
    organization: string;
    shortName: string;
    pctHeld: number;
    position: number;
    value: number;
    pctChange: number | null;
    reportDate: string;
  }>;
}

function formatCompactShares(n: number): string {
  if (!n || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function formatPersonType(code: string): string {
  const map: Record<string, string> = {
    IA: "투자자문",
    IC: "투자사/펀드",
    HC: "지주사",
    CO: "법인",
    IN: "개인",
    BK: "은행",
    BD: "증권사",
    EP: "연기금",
    IV: "보험",
    PN: "파트너십",
    FI: "해외기관",
    OO: "기타기관",
  };
  return map[code] || code || "";
}

function getCutoffMonth(range: InsiderRange): string | null {
  const now = new Date();
  if (range === "ALL") return null;
  if (range === "YTD") return `${now.getFullYear()}-01`;
  const years =
    range === "1Y" ? 1 : range === "3Y" ? 3 : range === "5Y" ? 5 : 10;
  const d = new Date(now);
  d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 7);
}

export function StockAnalyticsStrip({
  ticker,
  initialHistory,
}: {
  ticker: string;
  initialHistory?: FiveYearMetricPoint[];
}) {
  const [panel, setPanel] = useState<PanelKey>("financials");
  const [collapsed, setCollapsed] = useState(false);
  const [ownership, setOwnership] = useState<OwnershipPayload | null>(null);
  const [loadingOwn, setLoadingOwn] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [insiderRange, setInsiderRange] = useState<InsiderRange>("5Y");
  const [sharesRange, setSharesRange] = useState<SharesRange>("ALL");
  const [txFilter, setTxFilter] = useState<"open" | "all">("open");
  const [txSortKey, setTxSortKey] = useState<
    "date" | "shares" | "tradePct" | "value" | "priceChangePct"
  >("date");
  const [txSortDir, setTxSortDir] = useState<"desc" | "asc">("desc");
  const [guruHolders, setGuruHolders] = useState<
    Array<{
      guru_slug: string;
      guru_name: string;
      firm_name: string;
      style_tag: string;
      period_end: string;
      portfolio_weight_pct: number;
      shares_change_pct: number | null;
      action_type: string;
      value_usd: number;
    }>
  >([]);
  const [guruLoadedTicker, setGuruLoadedTicker] = useState<string>("");

  async function loadOwnership(opts?: { refresh?: boolean; more?: boolean }) {
    if (opts?.more) setLoadingMore(true);
    else setLoadingOwn(true);
    try {
      const qs = new URLSearchParams();
      if (opts?.refresh) qs.set("refresh", "1");
      if (opts?.more) qs.set("more", "1");
      const query = qs.toString() ? `?${qs.toString()}` : "";
      const res = await fetch(`/api/stocks/${ticker}/ownership${query}`);
      if (res.ok) setOwnership(await res.json());
    } finally {
      setLoadingOwn(false);
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    if (
      (panel === "insider" || panel === "institutional") &&
      (!ownership || ownership.ticker !== ticker) &&
      !loadingOwn
    ) {
      void loadOwnership();
    }
    if (panel === "institutional" && guruLoadedTicker !== ticker) {
      setGuruLoadedTicker(ticker);
      fetch(`/api/gurus?ticker=${encodeURIComponent(ticker)}`)
        .then((r) => (r.ok ? r.json() : { tickerHolders: [] }))
        .then((j) => setGuruHolders(j.tickerHolders ?? []))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, ticker]);

  const filteredMonthly = useMemo(() => {
    const series = ownership?.monthlySeries ?? [];
    if (series.length === 0) return [];
    const cutoff = getCutoffMonth(insiderRange);
    if (!cutoff) {
      // Trim leading months before first insider trade or keep up to 15Y max if no trades
      const firstTxIdx = series.findIndex(
        (p) =>
          p.buy10b5Shares +
            p.buyOtherShares +
            p.sell10b5Shares +
            p.sellOtherShares >
          0
      );
      if (firstTxIdx > 0) {
        return series.slice(Math.max(0, firstTxIdx - 3));
      }
      return series.slice(-120);
    }
    return series.filter((p) => p.month >= cutoff);
  }, [ownership?.monthlySeries, insiderRange]);

  const maxWindowShares = useMemo(() => {
    const ws = ownership?.windows ?? [];
    let m = 0;
    for (const w of ws) {
      if (w.buyTotalShares > m) m = w.buyTotalShares;
      if (w.sellTotalShares > m) m = w.sellTotalShares;
    }
    return m || 1;
  }, [ownership?.windows]);

  const filteredTxs = useMemo(() => {
    const list = ownership?.transactions ?? [];
    const base =
      txFilter === "open"
        ? list.filter((t) => t.action === "Buy" || t.action === "Sale")
        : list;

    return [...base].sort((a, b) => {
      const mul = txSortDir === "desc" ? -1 : 1;
      if (txSortKey === "date") {
        return a.date.localeCompare(b.date) * mul;
      }
      const av = a[txSortKey] ?? -Infinity;
      const bv = b[txSortKey] ?? -Infinity;
      return (Number(av) - Number(bv)) * mul;
    });
  }, [ownership?.transactions, txFilter, txSortKey, txSortDir]);

  function toggleTxSort(
    key: "date" | "shares" | "tradePct" | "value" | "priceChangePct"
  ) {
    if (txSortKey === key) {
      setTxSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setTxSortKey(key);
      setTxSortDir("desc");
    }
  }

  const combinedOwnershipSeries = useMemo(() => {
    const shares = ownership?.sharesHistory ?? [];
    const inst = ownership?.instHistory ?? [];
    const byYm = new Map<
      string,
      { month: string; sharesM: number | null; instPct: number | null }
    >();

    for (const s of shares) {
      const ym = s.date.slice(0, 7);
      byYm.set(ym, { month: ym, sharesM: s.sharesM, instPct: null });
    }
    for (const h of inst) {
      const ym = h.date.slice(0, 7);
      const prev = byYm.get(ym) ?? { month: ym, sharesM: null, instPct: null };
      prev.instPct = h.pct;
      byYm.set(ym, prev);
    }

    let arr = Array.from(byYm.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    if (sharesRange !== "ALL") {
      const years = sharesRange === "3Y" ? 3 : sharesRange === "5Y" ? 5 : 10;
      const d = new Date();
      d.setFullYear(d.getFullYear() - years);
      const cutoff = d.toISOString().slice(0, 7);
      arr = arr.filter((p) => p.month >= cutoff);
    }
    return arr;
  }, [ownership?.sharesHistory, ownership?.instHistory, sharesRange]);

  const pieSlices = useMemo(() => {
    const b = ownership?.breakdown;
    if (!b || (b.insidersPct == null && b.institutionsPct == null)) return [];
    const inst = Math.min(100, Math.max(0, b.institutionsPct ?? 0));
    const ins = Math.min(100 - inst, Math.max(0, b.insidersPct ?? 0));
    const other = Math.max(0, Number((100 - inst - ins).toFixed(2)));
    return [
      {
        name: "기관 (Institutions)",
        value: Number(inst.toFixed(1)),
        color: "#3b82f6",
      },
      {
        name: "내부자 (Insiders)",
        value: Number(ins.toFixed(1)),
        color: "#10b981",
      },
      { name: "개인·기타", value: Number(other.toFixed(1)), color: "#64748b" },
    ].filter((s) => s.value > 0);
  }, [ownership?.breakdown]);

  const latestSharesM =
    ownership?.sharesHistory && ownership.sharesHistory.length > 0
      ? ownership.sharesHistory[ownership.sharesHistory.length - 1].sharesM
      : null;

  return (
    <section className="rounded-xl border card-surface p-4 space-y-3">
      {/* Top Level Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 subtle-surface p-1">
          {[
            {
              key: "financials" as PanelKey,
              label: "5년 재무 추이 (7종)",
              icon: BarChart3,
            },
            {
              key: "insider" as PanelKey,
              label: "Insider Trading",
              icon: UserCheck,
            },
            {
              key: "institutional" as PanelKey,
              label: "Institutional Ownership",
              icon: Building2,
            },
          ].map((btn) => {
            const Icon = btn.icon;
            const active = panel === btn.key;
            return (
              <button
                key={btn.key}
                onClick={() => {
                  setPanel(btn.key);
                  setCollapsed(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-emerald-500" />
                {btn.label}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer px-2 py-1"
        >
          {collapsed ? (
            <>
              펼치기 <ChevronDown className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              접기 <ChevronUp className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <>
          {/* Panel 1: 5-Year 7-Metric Compact 4-Col Grid */}
          {panel === "financials" && (
            <FiveYearFinancialCharts
              ticker={ticker}
              initialHistory={initialHistory}
            />
          )}

          {/* Panel 2: GuruFocus-Style Insider Trading */}
          {panel === "insider" && (
            <div className="space-y-4">
              {/* Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-slate-500">
                  <span>
                    출처: {ownership?.source || "SEC EDGAR Form 4 원본 XML"}
                  </span>
                  {ownership?.meta && ownership.meta.parsedForm4Count > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      Form 4 {ownership.meta.parsedForm4Count} /{" "}
                      {ownership.meta.totalForm4Available}건 수집
                      {ownership.meta.oldestTxDate
                        ? ` (${ownership.meta.oldestTxDate.slice(0, 7)} ~ ${
                            ownership.meta.newestTxDate?.slice(0, 7) ?? ""
                          })`
                        : ""}
                    </span>
                  )}
                  {ownership?.meta && ownership.meta.splitsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10px]">
                      분할 조정 반영
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {ownership?.meta?.hasMoreForm4 && (
                    <button
                      onClick={() => void loadOwnership({ more: true })}
                      disabled={loadingMore || loadingOwn}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      <Download
                        className={`w-3 h-3 ${loadingMore ? "animate-bounce" : ""}`}
                      />
                      {loadingMore
                        ? "과거 Form 4 불러오는 중..."
                        : "과거 더 불러오기 (최대 10년+)"}
                    </button>
                  )}
                  <button
                    onClick={() => void loadOwnership({ refresh: true })}
                    disabled={loadingOwn || loadingMore}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${loadingOwn ? "animate-spin" : ""}`}
                    />
                    새로고침
                  </button>
                </div>
              </div>

              {/* Superinvestor (Guru 13F) Bidirectional Strip */}
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-500" />
                    이 종목을 보유 중인 슈퍼투자자 (SEC 13F · {guruHolders.length}명)
                  </div>
                  <Link
                    href="/gurus"
                    className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                  >
                    전체 구루 13F 보기
                    <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </div>
                {guruHolders.length === 0 ? (
                  <div className="text-[11px] text-slate-500">
                    현재 추적 중인 슈퍼투자자 20인의 최신 13F에서 보유 내역이 없거나 동기화 전입니다.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {guruHolders.map((g) => (
                      <Link
                        key={g.guru_slug}
                        href={`/gurus/${encodeURIComponent(g.guru_slug)}`}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs hover:border-emerald-500/50 transition-colors"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {g.guru_name.split(" (")[0]}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {g.firm_name} · 비중 {g.portfolio_weight_pct.toFixed(1)}%
                          </div>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            g.action_type === "NEW" || g.action_type === "ADD"
                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                              : g.action_type === "TRIM"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                          }`}
                        >
                          {g.action_type}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {loadingOwn && !ownership ? (
                <div className="py-10 text-center space-y-1">
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {ticker} SEC EDGAR Form 4 원본 XML을 수집·분석하는 중...
                  </div>
                  <div className="text-[11px] text-slate-400">
                    최초 1회만 약 5~10초 소요되며 이후에는 Supabase 캐시에서 즉시 열립니다.
                  </div>
                </div>
              ) : !ownership || ownership.transactions.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  조회된 내부자 매매(Form 4) 기록이 없습니다.
                </div>
              ) : (
                <>
                  {/* GuruFocus Split Layout: Left Window Bars + Right Dual-Axis Charts */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                    {/* Left: Insider Buys & Sells Volume Mirror Bars */}
                    <div className="xl:col-span-5 rounded-lg border subtle-surface p-3.5 flex flex-col justify-between">
                      <div>
                        <div className="text-center text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2">
                          {ticker} Insider Buys &amp; Sells Volume (장내 매매 P·S)
                        </div>

                        <div className="grid grid-cols-[1fr_76px_1fr] items-center text-[11px] font-semibold mb-1.5 px-1">
                          <span className="text-left text-emerald-600 dark:text-emerald-400">
                            Insider Buys
                          </span>
                          <span className="text-center text-slate-500">VS</span>
                          <span className="text-right text-rose-600 dark:text-rose-400">
                            Insider Sells
                          </span>
                        </div>

                        {/* Legend */}
                        <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] text-slate-500 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-800 inline-block" />
                            <span className="w-2.5 h-2.5 rounded-xs bg-rose-800 inline-block" />
                            Rule 10b5-1
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" />
                            Other Trades
                          </span>
                        </div>

                        {/* Mirror Rows */}
                        <div className="space-y-2">
                          {ownership.windows.map((w) => {
                            const buyTotalPct = Math.min(
                              100,
                              (w.buyTotalShares / maxWindowShares) * 100
                            );
                            const buy10b5Pct =
                              w.buyTotalShares > 0
                                ? (w.buy10b5Shares / w.buyTotalShares) * 100
                                : 0;

                            const sellTotalPct = Math.min(
                              100,
                              (w.sellTotalShares / maxWindowShares) * 100
                            );
                            const sell10b5Pct =
                              w.sellTotalShares > 0
                                ? (w.sell10b5Shares / w.sellTotalShares) * 100
                                : 0;

                            return (
                              <div
                                key={w.key}
                                title={`${w.label} | 매수: ${w.buyTotalShares.toLocaleString()}주 (${w.buyCount}건, ${formatCurrency(w.buyValue)}) | 매도: ${w.sellTotalShares.toLocaleString()}주 (${w.sellCount}건, ${formatCurrency(w.sellValue)})`}
                                className="grid grid-cols-[44px_1fr_72px_1fr_44px] items-center gap-1.5 text-[11px]"
                              >
                                <span className="text-right tabular-nums font-medium text-slate-700 dark:text-slate-300">
                                  {formatCompactShares(w.buyTotalShares)}
                                </span>

                                {/* Left Buy Bar (grows right-to-left) */}
                                <div className="h-4 rounded-xs bg-slate-200/70 dark:bg-slate-800/80 overflow-hidden flex justify-end">
                                  {buyTotalPct > 0 && (
                                    <div
                                      style={{
                                        width: `${Math.max(buyTotalPct, 3)}%`,
                                      }}
                                      className="h-full flex"
                                    >
                                      {buy10b5Pct > 0 && (
                                        <div
                                          style={{ width: `${buy10b5Pct}%` }}
                                          className="h-full bg-emerald-800"
                                        />
                                      )}
                                      <div className="h-full flex-1 bg-emerald-500" />
                                    </div>
                                  )}
                                </div>

                                <span className="text-center text-[10px] font-semibold text-slate-500 dark:text-slate-400 tracking-tight">
                                  {w.label}
                                </span>

                                {/* Right Sell Bar (grows left-to-right) */}
                                <div className="h-4 rounded-xs bg-slate-200/70 dark:bg-slate-800/80 overflow-hidden flex justify-start">
                                  {sellTotalPct > 0 && (
                                    <div
                                      style={{
                                        width: `${Math.max(sellTotalPct, 3)}%`,
                                      }}
                                      className="h-full flex"
                                    >
                                      {sell10b5Pct > 0 && (
                                        <div
                                          style={{ width: `${sell10b5Pct}%` }}
                                          className="h-full bg-rose-800"
                                        />
                                      )}
                                      <div className="h-full flex-1 bg-rose-500" />
                                    </div>
                                  )}
                                </div>

                                <span className="text-left tabular-nums font-medium text-slate-700 dark:text-slate-300">
                                  {formatCompactShares(w.sellTotalShares)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-3 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          내부자 지분율:{" "}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {ownership.breakdown?.insidersPct != null
                              ? `${ownership.breakdown.insidersPct.toFixed(1)}%`
                              : "-"}
                          </strong>
                        </span>
                        <span>막대에 마우스 올리면 건수·금액 표시</span>
                      </div>
                    </div>

                    {/* Right: Two Stacked GuruFocus Dual-Axis Charts */}
                    <div className="xl:col-span-7 space-y-3">
                      {/* Shared Range Toggle */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 subtle-surface p-0.5">
                          {(
                            [
                              "YTD",
                              "1Y",
                              "3Y",
                              "5Y",
                              "10Y",
                              "ALL",
                            ] as InsiderRange[]
                          ).map((r) => (
                            <button
                              key={r}
                              onClick={() => setInsiderRange(r)}
                              className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                                insiderRange === r
                                  ? "bg-blue-600 text-white"
                                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                              }`}
                            >
                              {r === "ALL" ? "All" : r}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-800" />
                            Buys (10b5-1)
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            Buys (Other)
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-rose-800" />
                            Sells (10b5-1)
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-rose-500" />
                            Sells (Other)
                          </span>
                        </div>
                      </div>

                      {/* Chart 1: Volume of Insider Trades + Price */}
                      <div className="rounded-lg border subtle-surface p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Volume of Insider Trades (주식수 · 주가)
                          </span>
                          <span className="text-[10px] text-slate-400">
                            좌축: 주식수 / 우축: 주가 ($)
                          </span>
                        </div>
                        <div className="h-44 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                              data={filteredMonthly}
                              margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="month"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                minTickGap={28}
                              />
                              <YAxis
                                yAxisId="left"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) =>
                                  formatCompactShares(Number(v))
                                }
                              />
                              <YAxis
                                yAxisId="right"
                                orientation="right"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `$${v}`}
                                domain={["auto", "auto"]}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "var(--bg-card)",
                                  borderColor: "var(--border-card)",
                                  borderRadius: "8px",
                                  fontSize: "11px",
                                  color: "var(--text-main)",
                                }}
                                formatter={(val, name) => {
                                  const num = Number(val);
                                  if (name === "price")
                                    return [`$${num.toFixed(2)}`, "주가"];
                                  const map: Record<string, string> = {
                                    buy10b5Shares: "매수 (10b5-1)",
                                    buyOtherShares: "매수 (일반)",
                                    sell10b5Shares: "매도 (10b5-1)",
                                    sellOtherShares: "매도 (일반)",
                                  };
                                  return [
                                    `${num.toLocaleString()}주`,
                                    map[String(name)] ?? String(name),
                                  ];
                                }}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="buy10b5Shares"
                                stackId="buy"
                                fill="#166534"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="buyOtherShares"
                                stackId="buy"
                                fill="#22c55e"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="sell10b5Shares"
                                stackId="sell"
                                fill="#991b1b"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="sellOtherShares"
                                stackId="sell"
                                fill="#ef4444"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Line
                                yAxisId="right"
                                type="monotone"
                                dataKey="price"
                                stroke="#94a3b8"
                                strokeWidth={1.8}
                                dot={false}
                                connectNulls
                                isAnimationActive={false}
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      {/* Chart 2: Number of Insider Trades + Price */}
                      <div className="rounded-lg border subtle-surface p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Number of Insider Trades (거래건수 · 주가)
                          </span>
                          <span className="text-[10px] text-slate-400">
                            좌축: 건수 / 우축: 주가 ($)
                          </span>
                        </div>
                        <div className="h-44 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                              data={filteredMonthly}
                              margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="month"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                minTickGap={28}
                              />
                              <YAxis
                                yAxisId="left"
                                allowDecimals={false}
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                              />
                              <YAxis
                                yAxisId="right"
                                orientation="right"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `$${v}`}
                                domain={["auto", "auto"]}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "var(--bg-card)",
                                  borderColor: "var(--border-card)",
                                  borderRadius: "8px",
                                  fontSize: "11px",
                                  color: "var(--text-main)",
                                }}
                                formatter={(val, name) => {
                                  const num = Number(val);
                                  if (name === "price")
                                    return [`$${num.toFixed(2)}`, "주가"];
                                  const map: Record<string, string> = {
                                    buy10b5Count: "매수 건수 (10b5-1)",
                                    buyOtherCount: "매수 건수 (일반)",
                                    sell10b5Count: "매도 건수 (10b5-1)",
                                    sellOtherCount: "매도 건수 (일반)",
                                  };
                                  return [
                                    `${num}건`,
                                    map[String(name)] ?? String(name),
                                  ];
                                }}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="buy10b5Count"
                                stackId="buyC"
                                fill="#166534"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="buyOtherCount"
                                stackId="buyC"
                                fill="#22c55e"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="sell10b5Count"
                                stackId="sellC"
                                fill="#991b1b"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Bar
                                yAxisId="left"
                                dataKey="sellOtherCount"
                                stackId="sellC"
                                fill="#ef4444"
                                maxBarSize={14}
                                isAnimationActive={false}
                              />
                              <Line
                                yAxisId="right"
                                type="monotone"
                                dataKey="price"
                                stroke="#3b82f6"
                                strokeWidth={1.8}
                                dot={false}
                                connectNulls
                                isAnimationActive={false}
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Detailed Form 4 Transactions Table */}
                  <div className="rounded-lg border subtle-surface overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        상세 내부자 거래 내역 ({filteredTxs.length}건)
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
                        <button
                          onClick={() => setTxFilter("open")}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            txFilter === "open"
                              ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                              : "text-slate-500"
                          }`}
                        >
                          장내 매수·매도 (P·S)
                        </button>
                        <button
                          onClick={() => setTxFilter("all")}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            txFilter === "all"
                              ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                              : "text-slate-500"
                          }`}
                        >
                          전체 공시 (수여·행사 포함)
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-auto">
                      <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
                        <thead className="sticky top-0 card-surface border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                          <tr>
                            <th className="py-2 px-3 font-medium">임원 / 직책</th>
                            <th
                              onClick={() => toggleTxSort("date")}
                              className="py-2 px-2 font-medium cursor-pointer hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                            >
                              거래일 {txSortKey === "date" ? (txSortDir === "desc" ? "↓" : "↑") : ""}
                            </th>
                            <th className="py-2 px-2 font-medium whitespace-nowrap">구분</th>
                            <th className="py-2 px-2 font-medium whitespace-nowrap">재량</th>
                            <th
                              onClick={() => toggleTxSort("shares")}
                              className="py-2 px-2 font-medium text-right cursor-pointer hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                            >
                              거래수량 {txSortKey === "shares" ? (txSortDir === "desc" ? "↓" : "↑") : ""}
                            </th>
                            <th className="py-2 px-2 font-medium text-right whitespace-nowrap">
                              이전 보유
                            </th>
                            <th className="py-2 px-2 font-medium text-right whitespace-nowrap">
                              거래 후 보유
                            </th>
                            <th className="py-2 px-2 font-medium text-right whitespace-nowrap">
                              거래단가($)
                            </th>
                            <th
                              onClick={() => toggleTxSort("tradePct")}
                              className="py-2 px-2 font-medium text-right cursor-pointer hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                              title="기존 보유 수량 대비 매매 비중 (%)"
                            >
                              Trade % {txSortKey === "tradePct" ? (txSortDir === "desc" ? "↓" : "↑") : ""}
                            </th>
                            <th
                              onClick={() => toggleTxSort("value")}
                              className="py-2 px-2 font-medium text-right cursor-pointer hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                            >
                              금액($K) {txSortKey === "value" ? (txSortDir === "desc" ? "↓" : "↑") : ""}
                            </th>
                            <th
                              onClick={() => toggleTxSort("priceChangePct")}
                              className="py-2 px-2 font-medium text-right cursor-pointer hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                              title={
                                ownership.currentPrice != null
                                  ? `현재가 $${ownership.currentPrice.toFixed(2)} 대비 수익률`
                                  : "거래 단가 대비 현재가 변화율"
                              }
                            >
                              거래 후 주가%{" "}
                              {txSortKey === "priceChangePct"
                                ? txSortDir === "desc"
                                  ? "↓"
                                  : "↑"
                                : ""}
                            </th>
                            <th className="py-2 px-2 font-medium whitespace-nowrap">
                              보유 형태
                            </th>
                            <th className="py-2 px-3 font-medium text-right whitespace-nowrap">
                              공시일
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                          {filteredTxs.slice(0, 80).map((tx) => {
                            const ownershipLabel =
                              tx.sharesOwnedAfter != null
                                ? `${tx.sharesOwnedAfter.toLocaleString()} (${
                                    tx.ownershipType || "Direct"
                                  }${tx.ownershipNote ? `: ${tx.ownershipNote}` : ""})`
                                : tx.ownershipType || "-";

                            return (
                              <tr
                                key={tx.id}
                                className="hover:bg-slate-100/60 dark:hover:bg-slate-800/30"
                              >
                                <td className="py-1.5 px-3">
                                  <div className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[165px]">
                                    {tx.filerName}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate max-w-[165px]">
                                    {tx.filerRelation}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                  {tx.date}
                                </td>
                                <td className="py-1.5 px-2 whitespace-nowrap">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      tx.action === "Buy"
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                        : tx.action === "Sale"
                                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                        : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                                    }`}
                                  >
                                    {tx.action}
                                    {tx.code ? ` (${tx.code})` : ""}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 whitespace-nowrap">
                                  {tx.is10b5One ? (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
                                      10b5-1
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-400">
                                      재량
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                  {tx.shares.toLocaleString()}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums text-slate-500 whitespace-nowrap">
                                  {tx.sharesBefore != null
                                    ? tx.sharesBefore.toLocaleString()
                                    : "-"}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                  {tx.sharesOwnedAfter != null
                                    ? tx.sharesOwnedAfter.toLocaleString()
                                    : "-"}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                  {tx.price != null ? `$${tx.price.toFixed(2)}` : "-"}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                                  {tx.isNewPosition ? (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium">
                                      신규
                                    </span>
                                  ) : tx.tradePct != null ? (
                                    <span
                                      className={`font-medium ${
                                        tx.tradePct >= 20
                                          ? tx.action === "Buy"
                                            ? "text-emerald-600 dark:text-emerald-400"
                                            : "text-rose-600 dark:text-rose-400"
                                          : "text-slate-700 dark:text-slate-300"
                                      }`}
                                    >
                                      {tx.tradePct.toFixed(1)}%
                                    </span>
                                  ) : (
                                    "-"
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">
                                  {tx.value > 0
                                    ? `$${(tx.value / 1000).toFixed(1)}K`
                                    : "-"}
                                </td>
                                <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                                  {tx.priceChangePct != null ? (
                                    <span
                                      className={`font-medium ${
                                        tx.priceChangePct >= 0
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-rose-600 dark:text-rose-400"
                                      }`}
                                    >
                                      {tx.priceChangePct >= 0 ? "+" : ""}
                                      {tx.priceChangePct.toFixed(2)}%
                                    </span>
                                  ) : (
                                    "-"
                                  )}
                                </td>
                                <td
                                  title={ownershipLabel}
                                  className="py-1.5 px-2 text-[11px] text-slate-500 truncate max-w-[165px]"
                                >
                                  {ownershipLabel}
                                </td>
                                <td className="py-1.5 px-3 text-right whitespace-nowrap tabular-nums">
                                  {tx.secUrl ? (
                                    <a
                                      href={tx.secUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                                    >
                                      {tx.filingDate || tx.date}
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  ) : (
                                    tx.filingDate || tx.date
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Panel 3: Institutional Ownership + Long-Term Shares Outstanding History */}
          {panel === "institutional" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  출처: 발행주식수 SEC EDGAR XBRL (최대 15년+) · 기관 지분 Yahoo Finance (13F 집계)
                </span>
                <button
                  onClick={() => void loadOwnership({ refresh: true })}
                  disabled={loadingOwn}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${loadingOwn ? "animate-spin" : ""}`}
                  />
                  새로고침
                </button>
              </div>

              {/* Superinvestor (Guru 13F) Bidirectional Strip */}
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-500" />
                    이 종목을 보유 중인 슈퍼투자자 (SEC 13F · {guruHolders.length}명)
                  </div>
                  <Link
                    href="/gurus"
                    className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                  >
                    전체 구루 13F 보기
                    <ArrowUpRight className="w-3 h-3" />
                  </Link>
                </div>
                {guruHolders.length === 0 ? (
                  <div className="text-[11px] text-slate-500">
                    현재 추적 중인 슈퍼투자자 20인의 최신 13F에서 보유 내역이 없거나 동기화 전입니다.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {guruHolders.map((g) => (
                      <Link
                        key={g.guru_slug}
                        href={`/gurus/${encodeURIComponent(g.guru_slug)}`}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs hover:border-emerald-500/50 transition-colors"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {g.guru_name.split(" (")[0]}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {g.firm_name} · 비중 {g.portfolio_weight_pct.toFixed(1)}%
                          </div>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                            g.action_type === "NEW" || g.action_type === "ADD"
                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                              : g.action_type === "TRIM"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                          }`}
                        >
                          {g.action_type}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {loadingOwn && !ownership ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  {ticker} 발행주식수 히스토리 및 기관 지분 데이터를 불러오는 중...
                </div>
              ) : !ownership ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  조회된 기관 지분 데이터가 없습니다.
                </div>
              ) : (
                <>
                  {/* Top Row: Long-Term Shares Outstanding + Institutional Ownership History Chart */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-8 rounded-lg border subtle-surface p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                            Shares Outstanding &amp; Institutional Ownership History
                          </div>
                          <div className="flex items-center gap-3 mt-0.5 text-[10px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                              Shares Outstanding (M, SEC)
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                              Institutional Ownership (%, 3Spread SEC 13F)
                            </span>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 p-0.5">
                          {(["3Y", "5Y", "10Y", "ALL"] as SharesRange[]).map(
                            (r) => (
                              <button
                                key={r}
                                onClick={() => setSharesRange(r)}
                                className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                                  sharesRange === r
                                    ? "bg-blue-600 text-white"
                                    : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                                }`}
                              >
                                {r === "ALL" ? "Max" : r}
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div className="h-56 w-full">
                        {combinedOwnershipSeries.length === 0 ? (
                          <div className="h-full flex items-center justify-center text-xs text-slate-400">
                            SEC 발행주식수 히스토리가 없습니다 (비미국 상장사일 수 있음).
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart
                              data={combinedOwnershipSeries}
                              margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="var(--chart-grid)"
                                vertical={false}
                              />
                              <XAxis
                                dataKey="month"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                minTickGap={30}
                              />
                              <YAxis
                                yAxisId="left"
                                tick={{ fontSize: 10, fill: "#60a5fa" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `${v}M`}
                                domain={["auto", "auto"]}
                              />
                              <YAxis
                                yAxisId="right"
                                orientation="right"
                                tick={{ fontSize: 10, fill: "#34d399" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `${v}%`}
                                domain={[0, "auto"]}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "var(--bg-card)",
                                  borderColor: "var(--border-card)",
                                  borderRadius: "8px",
                                  fontSize: "11px",
                                  color: "var(--text-main)",
                                }}
                                formatter={(val, name) => {
                                  if (name === "sharesM")
                                    return [
                                      `${Number(val).toFixed(2)}M주`,
                                      "발행주식수 (Shares Outstanding)",
                                    ];
                                  return [
                                    `${Number(val).toFixed(2)}%`,
                                    "기관 지분율",
                                  ];
                                }}
                              />
                              <Line
                                yAxisId="left"
                                type="monotone"
                                dataKey="sharesM"
                                stroke="#3b82f6"
                                strokeWidth={2}
                                dot={false}
                                connectNulls
                                isAnimationActive={false}
                              />
                              <Line
                                yAxisId="right"
                                type="monotone"
                                dataKey="instPct"
                                stroke="#22c55e"
                                strokeWidth={2}
                                dot={ownership.instHistory.length <= 4 ? { r: 3.5, fill: "#22c55e" } : false}
                                connectNulls
                                isAnimationActive={false}
                              />
                            </ComposedChart>
                          </ResponsiveContainer>
                        )}
                      </div>

                      {ownership.instHistory.length <= 1 ? (
                        <div className="text-[11px] text-slate-500 bg-slate-100/70 dark:bg-slate-800/50 rounded-md px-2.5 py-1.5">
                          발행주식수(파란선)는 SEC EDGAR 10~15년치 전체가 무료로 표시됩니다. 기관 지분율(초록선) 과거 다년 시계열은{" "}
                          <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-[10px]">
                            THREESPREAD_API_KEY
                          </code>{" "}
                          연결 시 자동 표시됩니다.
                        </div>
                      ) : (
                        <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead className="sticky top-0 card-surface border-b border-slate-200 dark:border-slate-800 text-[10px] text-slate-500">
                              <tr>
                                <th className="py-1.5 px-2.5 font-medium">기준일</th>
                                <th className="py-1.5 px-2.5 font-medium text-right">
                                  Institutional Ownership (%)
                                </th>
                                <th className="py-1.5 px-2.5 font-medium text-right">
                                  보유 주식수 (Mil)
                                </th>
                                <th className="py-1.5 px-2.5 font-medium text-right">출처</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                              {[...ownership.instHistory]
                                .reverse()
                                .slice(0, 24)
                                .map((row) => (
                                  <tr key={row.date}>
                                    <td className="py-1 px-2.5 tabular-nums text-slate-600 dark:text-slate-400">
                                      {row.date}
                                    </td>
                                    <td className="py-1 px-2.5 text-right tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                                      {row.pct.toFixed(2)}%
                                    </td>
                                    <td className="py-1 px-2.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                                      {row.sharesM != null
                                        ? `${row.sharesM.toFixed(3)}M`
                                        : "-"}
                                    </td>
                                    <td className="py-1 px-2.5 text-right text-[10px] text-slate-400">
                                      {row.source}
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Right: Breakdown KPIs + Donut */}
                    <div className="lg:col-span-4 rounded-lg border subtle-surface p-3.5 flex flex-col justify-between gap-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2">
                          <div className="text-[10px] text-slate-500">기관 보유율</div>
                          <div className="text-base font-bold tabular-nums text-sky-600 dark:text-sky-400">
                            {ownership.breakdown?.institutionsPct != null
                              ? `${ownership.breakdown.institutionsPct.toFixed(1)}%`
                              : "-"}
                          </div>
                        </div>
                        <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2">
                          <div className="text-[10px] text-slate-500">보유 기관 수</div>
                          <div className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                            {ownership.breakdown?.institutionsCount != null
                              ? `${ownership.breakdown.institutionsCount.toLocaleString()}곳`
                              : "-"}
                          </div>
                        </div>
                        <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2">
                          <div className="text-[10px] text-slate-500">내부자 지분율</div>
                          <div className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {ownership.breakdown?.insidersPct != null
                              ? `${ownership.breakdown.insidersPct.toFixed(1)}%`
                              : "-"}
                          </div>
                        </div>
                        <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2">
                          <div className="text-[10px] text-slate-500">발행주식수</div>
                          <div className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                            {latestSharesM != null ? `${latestSharesM.toFixed(2)}M` : "-"}
                          </div>
                        </div>
                      </div>

                      {pieSlices.length > 0 && (
                        <div className="flex items-center gap-3">
                          <div className="h-32 w-32 shrink-0">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={pieSlices}
                                  dataKey="value"
                                  nameKey="name"
                                  cx="50%"
                                  cy="50%"
                                  innerRadius={28}
                                  outerRadius={52}
                                  paddingAngle={2}
                                  isAnimationActive={false}
                                >
                                  {pieSlices.map((s) => (
                                    <Cell key={s.name} fill={s.color} />
                                  ))}
                                </Pie>
                                <Tooltip
                                  contentStyle={{
                                    backgroundColor: "var(--bg-card)",
                                    borderColor: "var(--border-card)",
                                    borderRadius: "8px",
                                    fontSize: "11px",
                                    color: "var(--text-main)",
                                  }}
                                  formatter={(v) => [`${v}%`, "비중"]}
                                />
                              </PieChart>
                            </ResponsiveContainer>
                          </div>
                          <div className="space-y-1.5 text-xs flex-1">
                            {pieSlices.map((s) => (
                              <div
                                key={s.name}
                                className="flex items-center justify-between"
                              >
                                <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 text-[11px]">
                                  <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: s.color }}
                                  />
                                  {s.name}
                                </span>
                                <span className="font-semibold tabular-nums text-[11px]">
                                  {s.value}%
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bottom Row: Top 10 Institutions (Left) + SC 13D/13G 5%+ Beneficial Owners (Right) */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                    {ownership.topInstitutions.length > 0 && (
                      <div
                        className={`${
                          ownership.beneficialOwners &&
                          ownership.beneficialOwners.length > 0
                            ? "xl:col-span-7"
                            : "xl:col-span-12"
                        } rounded-lg border subtle-surface p-3.5`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            상위 10대 기관 보유 비중 (%, 13F 기준)
                          </span>
                          {ownership.topInstitutions[0]?.reportDate && (
                            <span className="text-[10px] text-slate-500">
                              기준일: {ownership.topInstitutions[0].reportDate}
                            </span>
                          )}
                        </div>
                        <div className="h-56 w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={ownership.topInstitutions}
                              layout="vertical"
                              margin={{ top: 2, right: 20, left: 10, bottom: 2 }}
                            >
                              <CartesianGrid
                                strokeDasharray="3 3"
                                stroke="var(--chart-grid)"
                                horizontal={false}
                              />
                              <XAxis
                                type="number"
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(v) => `${v}%`}
                              />
                              <YAxis
                                type="category"
                                dataKey="shortName"
                                width={148}
                                tick={{ fontSize: 10, fill: "#94a3b8" }}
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
                                formatter={(val, _n, props) => {
                                  const row =
                                    props.payload as OwnershipPayload["topInstitutions"][number];
                                  const chg =
                                    row.pctChange != null
                                      ? ` (전분기 ${row.pctChange >= 0 ? "+" : ""}${row.pctChange}%)`
                                      : "";
                                  return [
                                    `${val}% · ${formatCurrency(row.value)}${chg}`,
                                    row.organization,
                                  ];
                                }}
                              />
                              <Bar
                                dataKey="pctHeld"
                                fill="#3b82f6"
                                radius={[0, 4, 4, 0]}
                                isAnimationActive={false}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    )}

                    {/* Major 5%+ Beneficial Owners (SC 13D / 13G) */}
                    {ownership.beneficialOwners &&
                      ownership.beneficialOwners.length > 0 && (
                        <div
                          className={`${
                            ownership.topInstitutions.length > 0
                              ? "xl:col-span-5"
                              : "xl:col-span-12"
                          } rounded-lg border subtle-surface p-3.5 flex flex-col`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div>
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                주요 5%+ 대주주 공시 (SC 13D / 13G)
                              </div>
                              <div className="text-[10px] text-slate-500">
                                비-13F 소형 펀드·행동주의 주주 포함 (최근 공시 기준)
                              </div>
                            </div>
                            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                              {ownership.beneficialOwners.length}곳
                            </span>
                          </div>

                          <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800/70">
                            {ownership.beneficialOwners.map((owner) => {
                              const isExit = owner.pct < 5;
                              return (
                                <div
                                  key={owner.filingId}
                                  className={`py-2 flex items-start justify-between gap-2 text-xs ${
                                    isExit ? "opacity-65" : ""
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[210px]">
                                        {owner.name}
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                          owner.scheduleType === "13D"
                                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                        }`}
                                      >
                                        {owner.scheduleType === "13D"
                                          ? "13D 행동주의"
                                          : "13G 단순"}
                                      </span>
                                      {owner.personType && (
                                        <span className="px-1 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[9px] text-slate-500 dark:text-slate-400">
                                          {formatPersonType(owner.personType)}
                                        </span>
                                      )}
                                      {isExit && (
                                        <span className="px-1 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[9px]">
                                          5% 미만 축소
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-500 tabular-nums">
                                      <span>
                                        {owner.shares.toLocaleString()}주
                                      </span>
                                      <span>·</span>
                                      <span>
                                        기준 {owner.eventDate || owner.filedDate}
                                      </span>
                                      {owner.sourceUrl && (
                                        <a
                                          href={owner.sourceUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                          SEC <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  <div className="text-right shrink-0 tabular-nums">
                                    <div
                                      className={`text-xs font-bold ${
                                        isExit
                                          ? "text-slate-500"
                                          : "text-emerald-600 dark:text-emerald-400"
                                      }`}
                                    >
                                      {owner.pct.toFixed(2)}%
                                    </div>
                                    {owner.prevPct != null &&
                                      owner.prevPct !== owner.pct && (
                                        <div
                                          className={`text-[10px] ${
                                            owner.pct > owner.prevPct
                                              ? "text-emerald-600 dark:text-emerald-400"
                                              : "text-rose-500"
                                          }`}
                                        >
                                          {owner.prevPct.toFixed(1)}% →{" "}
                                          {owner.pct.toFixed(1)}%
                                        </div>
                                      )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
