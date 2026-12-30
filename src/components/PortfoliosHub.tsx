"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Bookmark,
  Briefcase,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AccountRecord,
  AccountTransactionRecord,
  HoldingRecord,
  UserSettings,
} from "@/lib/types";
import { AccountsPanel } from "./AccountsPanel";
import { QuickAlertModal } from "./QuickAlertModal";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface WatchlistItemRow {
  id: string;
  watchlist_id: string;
  ticker: string;
  company_name: string;
  target_buy_price: number | null;
  target_sell_price: number | null;
  memo: string;
  current_price: number | null;
  pct_to_buy: number | null;
  pct_to_sell: number | null;
  in_buy_zone: boolean;
  metrics: Record<string, number | string | null>;
}

interface WatchlistGroup {
  id: string;
  name: string;
  description: string;
  view_preset: string;
  items: WatchlistItemRow[];
}

interface AlertRow {
  id: string;
  ticker: string;
  company_name: string;
  metric_type: string;
  operator: string;
  threshold_value: number | null;
  note: string;
  is_active: boolean;
  is_triggered: boolean;
  last_observed_value: number | null;
  last_checked_at: string | null;
  live_price: number | null;
  live_forward_pe: number | null;
  live_fcf_yield: number | null;
}

interface VirtualPortfolioItem {
  id: string;
  name: string;
  description: string;
  mode: "ledger" | "basket";
  initial_cash: number;
  benchmark_ticker: string;
  source_label: string;
  cash_balance: number;
  holdings_value: number;
  total_equity: number;
  total_deposited: number;
  total_return_usd: number;
  total_return_pct: number;
  realized_gain_usd: number;
  total_dividends_usd: number;
  holdings: Array<{
    ticker: string;
    company_name: string;
    sector: string;
    shares: number;
    avg_cost: number;
    current_price: number;
    market_value: number;
    weight_pct: number;
    gain_usd: number;
    gain_pct: number;
    roic: number | null;
    fcf_yield: number | null;
    forward_pe: number | null;
  }>;
  transactions: Array<{
    id: string;
    ticker: string;
    tx_type: string;
    trade_date: string;
    shares: number;
    price: number;
    note: string;
  }>;
  health: {
    weighted_roic: number | null;
    weighted_fcf_yield: number | null;
    top_sector: { name: string; weight: number } | null;
    warnings: string[];
  };
}

interface PerfPoint {
  date: string;
  portfolioReturnPct: number;
  benchmarkReturnPct: number;
  equityUsd: number;
}

// Shared View Presets (consistent across Screener, Watchlists, Compare!)
const SHARED_VIEW_PRESETS: Record<
  string,
  { label: string; cols: Array<{ key: string; label: string; fmt: "pct" | "x" | "mcap" | "num" }> }
> = {
  tamin: {
    label: "타민 뷰",
    cols: [
      { key: "roic", label: "ROIC", fmt: "pct" },
      { key: "fcf_yield", label: "FCF Yield", fmt: "pct" },
      { key: "forward_pe", label: "Fwd P/E", fmt: "x" },
      { key: "operating_margin", label: "영업이익률", fmt: "pct" },
      { key: "revenue_cagr_3y", label: "매출 3Y", fmt: "pct" },
    ],
  },
  valuation: {
    label: "밸류에이션",
    cols: [
      { key: "market_cap_m", label: "시총", fmt: "mcap" },
      { key: "pe_ttm", label: "P/E", fmt: "x" },
      { key: "forward_pe", label: "Fwd P/E", fmt: "x" },
      { key: "ev_ebitda", label: "EV/EBITDA", fmt: "x" },
      { key: "fcf_yield", label: "FCF Yield", fmt: "pct" },
    ],
  },
  profitability: {
    label: "수익성 · 해자",
    cols: [
      { key: "roic", label: "ROIC", fmt: "pct" },
      { key: "roic_5y_avg", label: "ROIC 5Y", fmt: "pct" },
      { key: "gross_margin", label: "매출총이익률", fmt: "pct" },
      { key: "operating_margin", label: "영업이익률", fmt: "pct" },
      { key: "piotroski_f", label: "F-Score", fmt: "num" },
    ],
  },
  safety: {
    label: "재무건전성",
    cols: [
      { key: "net_debt_to_ebitda", label: "순부채/EBITDA", fmt: "x" },
      { key: "debt_to_equity", label: "부채비율", fmt: "x" },
      { key: "piotroski_f", label: "F-Score", fmt: "num" },
      { key: "dividend_yield", label: "배당률", fmt: "pct" },
      { key: "return_1y_pct", label: "1년 수익률", fmt: "pct" },
    ],
  },
};

function formatMetricCell(val: unknown, fmt: "pct" | "x" | "mcap" | "num"): string {
  if (val == null || val === "") return "-";
  const n = Number(val);
  if (!Number.isFinite(n)) return "-";
  if (fmt === "pct") return `${n.toFixed(1)}%`;
  if (fmt === "x") return `${n.toFixed(1)}x`;
  if (fmt === "mcap") return n >= 1000 ? `$${(n / 1000).toFixed(1)}B` : `$${n.toFixed(0)}M`;
  return String(Math.round(n));
}

function fmtUsd(v: number | null | undefined, masked = false): string {
  if (masked) return "••••";
  if (v == null || !Number.isFinite(v)) return "-";
  return `$${v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PortfoliosHub({
  accounts,
  initialHoldings,
  initialTransactions,
  initialSettings,
  snapTradeReady,
}: {
  accounts: AccountRecord[];
  initialHoldings: HoldingRecord[];
  initialTransactions: AccountTransactionRecord[];
  initialSettings: UserSettings;
  snapTradeReady: boolean;
}) {
  const searchParams = useSearchParams();
  const { businessOwnerMode, privacyMode, refreshAlertLogs } = useDashboardPreferences();

  const initialTab = (searchParams.get("tab") as
    | "watchlists"
    | "virtual"
    | "alerts"
    | "accounts") || "watchlists";
  const [activeTab, setActiveTab] = useState<
    "watchlists" | "virtual" | "alerts" | "accounts"
  >(initialTab);

  // Watchlist State
  const [watchlists, setWatchlists] = useState<WatchlistGroup[]>([]);
  const [activeWlId, setActiveWlId] = useState<string>("");
  const [wlView, setWlView] = useState<string>("tamin");
  const [newWlName, setNewWlName] = useState("");
  const [addTicker, setAddTicker] = useState("");
  const [addTargetBuy, setAddTargetBuy] = useState("");
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [editingTargetVal, setEditingTargetVal] = useState<string>("");

  // Virtual Portfolio State
  const [vPortfolios, setVPortfolios] = useState<VirtualPortfolioItem[]>([]);
  const [activeVpId, setActiveVpId] = useState<string>("");
  const [vpPerf, setVpPerf] = useState<PerfPoint[]>([]);
  const [vpPerfLoading, setVpPerfLoading] = useState(false);
  const [newVpName, setNewVpName] = useState("");
  const [newVpCash, setNewVpCash] = useState("100000");
  const [txTicker, setTxTicker] = useState("");
  const [txType, setTxType] = useState<"BUY" | "SELL" | "DIVIDEND">("BUY");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txShares, setTxShares] = useState("10");
  const [txPrice, setTxPrice] = useState("");
  const [txNote, setTxNote] = useState("");

  // Alerts State
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [alertCheckMsg, setAlertCheckMsg] = useState<string | null>(null);
  const [alertModalTarget, setAlertModalTarget] = useState<{
    ticker: string;
    name?: string;
    price?: number | null;
  } | null>(null);

  const [loading, setLoading] = useState(true);

  async function loadAllData() {
    setLoading(true);
    try {
      const [wlRes, vpRes, alRes] = await Promise.all([
        fetch("/api/watchlists"),
        fetch("/api/virtual-portfolios"),
        fetch("/api/alerts"),
      ]);
      if (wlRes.ok) {
        const j = await wlRes.json();
        const wls = (j.watchlists ?? []) as WatchlistGroup[];
        setWatchlists(wls);
        if (!activeWlId && wls[0]) setActiveWlId(wls[0].id);
      }
      if (vpRes.ok) {
        const j = await vpRes.json();
        const vps = (j.portfolios ?? []) as VirtualPortfolioItem[];
        setVPortfolios(vps);
        if (!activeVpId && vps[0]) setActiveVpId(vps[0].id);
      }
      if (alRes.ok) {
        const j = await alRes.json();
        setAlerts(j.alerts ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAllData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load virtual portfolio vs SPY chart when activeVpId changes
  useEffect(() => {
    if (!activeVpId || activeTab !== "virtual") return;
    let active = true;
    setVpPerfLoading(true);
    fetch(`/api/virtual-portfolios/${encodeURIComponent(activeVpId)}/performance`)
      .then((r) => (r.ok ? r.json() : { series: [] }))
      .then((j) => {
        if (active) setVpPerf(j.series ?? []);
      })
      .finally(() => {
        if (active) setVpPerfLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeVpId, activeTab]);

  const activeWl = useMemo(
    () => watchlists.find((w) => w.id === activeWlId) ?? watchlists[0] ?? null,
    [watchlists, activeWlId]
  );

  const activeVp = useMemo(
    () => vPortfolios.find((p) => p.id === activeVpId) ?? vPortfolios[0] ?? null,
    [vPortfolios, activeVpId]
  );

  // Watchlist handlers
  async function handleCreateWatchlist(e: React.FormEvent) {
    e.preventDefault();
    if (!newWlName.trim()) return;
    const res = await fetch("/api/watchlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newWlName.trim() }),
    });
    if (res.ok) {
      const { watchlist } = await res.json();
      setNewWlName("");
      setActiveWlId(watchlist.id);
      await loadAllData();
    }
  }

  async function handleAddWatchlistItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWl || !addTicker.trim()) return;
    const res = await fetch("/api/watchlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        watchlist_id: activeWl.id,
        ticker: addTicker.trim().toUpperCase(),
        target_buy_price: addTargetBuy ? Number(addTargetBuy) : null,
      }),
    });
    if (res.ok) {
      setAddTicker("");
      setAddTargetBuy("");
      await loadAllData();
    }
  }

  async function handleSaveInlineTarget(itemId: string) {
    const val = editingTargetVal.trim() === "" ? null : Number(editingTargetVal);
    await fetch("/api/watchlists", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId, target_buy_price: val }),
    });
    setEditingTargetId(null);
    await loadAllData();
  }

  async function handleRemoveWatchlistItem(itemId: string) {
    await fetch(`/api/watchlists?itemId=${encodeURIComponent(itemId)}`, {
      method: "DELETE",
    });
    await loadAllData();
  }

  // Virtual Portfolio handlers
  async function handleCreateVp(e: React.FormEvent) {
    e.preventDefault();
    if (!newVpName.trim()) return;
    const res = await fetch("/api/virtual-portfolios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newVpName.trim(),
        initial_cash: Number(newVpCash) || 100000,
        mode: "ledger",
      }),
    });
    if (res.ok) {
      const { portfolio } = await res.json();
      setNewVpName("");
      setActiveVpId(portfolio.id);
      await loadAllData();
    }
  }

  async function handleAddVpTx(e: React.FormEvent) {
    e.preventDefault();
    if (!activeVp || !txTicker.trim() || !txPrice) return;
    const res = await fetch("/api/virtual-portfolios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        portfolio_id: activeVp.id,
        transaction: {
          ticker: txTicker.trim().toUpperCase(),
          tx_type: txType,
          trade_date: txDate,
          shares: Number(txShares) || 0,
          price: Number(txPrice) || 0,
          note: txNote,
        },
      }),
    });
    if (res.ok) {
      setTxTicker("");
      setTxPrice("");
      setTxNote("");
      await loadAllData();
    }
  }

  async function handleDeleteVp(id: string) {
    await fetch(`/api/virtual-portfolios?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    setActiveVpId("");
    await loadAllData();
  }

  async function handleDeleteVpTx(txId: string) {
    await fetch(`/api/virtual-portfolios?txId=${encodeURIComponent(txId)}`, {
      method: "DELETE",
    });
    await loadAllData();
  }

  // Alerts handlers
  async function handleCheckAlerts() {
    setCheckingAlerts(true);
    setAlertCheckMsg(null);
    try {
      const res = await fetch("/api/alerts/check", { method: "POST" });
      const j = await res.json();
      setAlertCheckMsg(
        `총 ${j.checked ?? 0}개 알림 조건 점검 완료 (신규 발동 ${j.triggered ?? 0}건)`
      );
      await Promise.all([loadAllData(), refreshAlertLogs()]);
    } finally {
      setCheckingAlerts(false);
    }
  }

  async function handleToggleAlert(a: AlertRow) {
    await fetch("/api/alerts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: a.id, is_active: !a.is_active }),
    });
    await loadAllData();
  }

  async function handleDeleteAlert(id: string) {
    await fetch(`/api/alerts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadAllData();
  }

  const metricLabel = (m: string) => {
    switch (m) {
      case "price":
        return "주가 ($)";
      case "fwd_pe":
        return "Forward P/E";
      case "fcf_yield":
        return "FCF Yield (%)";
      case "low_52w_pct":
        return "52주 신저가 근접 (%)";
      case "sec_filing":
        return "신규 SEC 공시";
      case "insider_buy":
        return "내부자 매수 (Form 4)";
      default:
        return m;
    }
  };

  const currentCols =
    SHARED_VIEW_PRESETS[wlView]?.cols ?? SHARED_VIEW_PRESETS.tamin.cols;

  return (
    <div className="space-y-5">
      {/* Header & Top Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-500" />
            포트폴리오 · 워치리스트 허브
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            관심종목 목표가, 가상 포트폴리오(Paper/Basket), 가치투자 알림, 실제 Fidelity/401k 계좌를 한곳에서 관리합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "watchlists" as const, label: "워치리스트 · 목표가", icon: Bookmark },
            { key: "virtual" as const, label: "가상 포트폴리오", icon: Briefcase },
            { key: "alerts" as const, label: `알림 (${alerts.filter((a) => a.is_active).length})`, icon: Bell },
            { key: "accounts" as const, label: "실제 계좌 · 원칙", icon: ShieldCheck },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  activeTab === t.key
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: WATCHLISTS WITH INLINE PRICE TARGETS */}
      {activeTab === "watchlists" && (
        <div className="space-y-4">
          {/* Watchlist Switcher + Create */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {watchlists.map((wl) => (
                <button
                  key={wl.id}
                  onClick={() => setActiveWlId(wl.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    activeWl?.id === wl.id
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {wl.name} ({wl.items.length})
                </button>
              ))}
            </div>

            <form onSubmit={handleCreateWatchlist} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newWlName}
                onChange={(e) => setNewWlName(e.target.value)}
                placeholder="새 워치리스트 이름"
                className="w-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                생성
              </button>
            </form>
          </div>

          {/* Add Ticker + Shared View Switcher */}
          {activeWl && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <form
                  onSubmit={handleAddWatchlistItem}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={addTicker}
                    onChange={(e) => setAddTicker(e.target.value)}
                    placeholder="티커 추가 (예: AAPL)"
                    className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs uppercase"
                  />
                  <input
                    type="number"
                    step="any"
                    value={addTargetBuy}
                    onChange={(e) => setAddTargetBuy(e.target.value)}
                    placeholder="목표 매수가 ($)"
                    className="w-32 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    종목 추가
                  </button>
                </form>

                {/* Shared View Preset Switcher (same views as Screener & Compare!) */}
                <div className="flex items-center gap-1 text-xs">
                  {Object.entries(SHARED_VIEW_PRESETS).map(([k, v]) => (
                    <button
                      key={k}
                      onClick={() => setWlView(k)}
                      className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                        wlView === k
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold border border-emerald-500/30"
                          : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  워치리스트를 불러오는 중...
                </div>
              ) : activeWl.items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  아직 추가된 종목이 없습니다. 위에서 티커를 추가하거나 구루 13F 페이지에서 &quot;워치리스트로 복사&quot;를 눌러 보세요.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                        <th className="py-2.5 px-3 text-left">종목</th>
                        {!businessOwnerMode && (
                          <th className="py-2.5 px-3 text-right">현재가</th>
                        )}
                        {!businessOwnerMode && (
                          <th className="py-2.5 px-3 text-right">목표 매수가 (인라인 편집)</th>
                        )}
                        {currentCols.map((c) => (
                          <th key={c.key} className="py-2.5 px-3 text-right">
                            {c.label}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right">알림 · 삭제</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                      {activeWl.items.map((it) => (
                        <tr
                          key={it.id}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                            it.in_buy_zone ? "bg-emerald-500/5" : ""
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <Link
                              href={`/stocks/${encodeURIComponent(it.ticker)}`}
                              className="font-bold text-slate-900 dark:text-white hover:text-emerald-500 inline-flex items-center gap-1"
                            >
                              {it.ticker}
                              <ArrowUpRight className="w-3 h-3" />
                            </Link>
                            <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                              {it.company_name}
                            </div>
                          </td>
                          {!businessOwnerMode && (
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                              {fmtUsd(it.current_price)}
                            </td>
                          )}
                          {!businessOwnerMode && (
                            <td className="py-2.5 px-3 text-right">
                              {editingTargetId === it.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="any"
                                    autoFocus
                                    value={editingTargetVal}
                                    onChange={(e) => setEditingTargetVal(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        void handleSaveInlineTarget(it.id);
                                      }
                                    }}
                                    className="w-20 text-right rounded-md border border-emerald-500 bg-transparent px-1.5 py-0.5 text-xs"
                                  />
                                  <button
                                    onClick={() => void handleSaveInlineTarget(it.id)}
                                    className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-semibold text-[10px] cursor-pointer"
                                  >
                                    저장
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => {
                                    setEditingTargetId(it.id);
                                    setEditingTargetVal(
                                      it.target_buy_price != null
                                        ? String(it.target_buy_price)
                                        : ""
                                    );
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 cursor-pointer"
                                >
                                  {it.target_buy_price != null ? (
                                    <>
                                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                        ${it.target_buy_price}
                                      </span>
                                      {it.pct_to_buy != null && (
                                        <span
                                          className={`text-[10px] font-semibold ${
                                            it.in_buy_zone
                                              ? "text-emerald-600 dark:text-emerald-400"
                                              : "text-slate-400"
                                          }`}
                                        >
                                          {it.in_buy_zone
                                            ? "매수권!"
                                            : `${it.pct_to_buy.toFixed(1)}%`}
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                      <Target className="w-3 h-3" />
                                      목표가 설정
                                    </span>
                                  )}
                                </button>
                              )}
                            </td>
                          )}
                          {currentCols.map((c) => (
                            <td
                              key={c.key}
                              className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200"
                            >
                              {businessOwnerMode &&
                              ["pe_ttm", "forward_pe", "ev_ebitda", "fcf_yield", "market_cap_m"].includes(
                                c.key
                              )
                                ? "—"
                                : formatMetricCell(it.metrics?.[c.key], c.fmt)}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() =>
                                  setAlertModalTarget({
                                    ticker: it.ticker,
                                    name: it.company_name,
                                    price: it.current_price,
                                  })
                                }
                                title="알림 설정"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500 cursor-pointer"
                              >
                                <Bell className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => void handleRemoveWatchlistItem(it.id)}
                                title="제거"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: VIRTUAL PORTFOLIOS (PAPER TRADING & BASKET TRACKING) */}
      {activeTab === "virtual" && (
        <div className="space-y-4">
          {/* Switcher + Create New Virtual Portfolio */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {vPortfolios.map((vp) => (
                <button
                  key={vp.id}
                  onClick={() => setActiveVpId(vp.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                    activeVp?.id === vp.id
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <span>{vp.name}</span>
                  <span
                    className={`text-[10px] font-mono ${
                      vp.total_return_pct >= 0 ? "text-emerald-500" : "text-rose-500"
                    }`}
                  >
                    {vp.total_return_pct >= 0 ? "+" : ""}
                    {vp.total_return_pct.toFixed(1)}%
                  </span>
                </button>
              ))}
            </div>

            <form onSubmit={handleCreateVp} className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={newVpName}
                onChange={(e) => setNewVpName(e.target.value)}
                placeholder="가상 포트 이름 (예: 타민 텐배거)"
                className="w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                value={newVpCash}
                onChange={(e) => setNewVpCash(e.target.value)}
                placeholder="초기 자금 ($)"
                className="w-28 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                포트 생성
              </button>
            </form>
          </div>

          {!activeVp ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                가상 포트폴리오를 만들어 투자 아이디어를 실시간 추적해 보세요.
              </div>
              <p className="text-xs text-slate-400">
                위에서 새 가상 포트폴리오를 만들거나, <strong>구루 13F</strong> 상세 페이지에서 &quot;가상 포트폴리오 복제&quot;를 클릭하면 1초 만에 S&P 500 대비 수익률 추적이 시작됩니다.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Summary KPIs + Health Score */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
                  <div className="text-[11px] text-slate-400">총 평가액</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                    {fmtUsd(activeVp.total_equity, privacyMode)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    현금 {fmtUsd(activeVp.cash_balance, privacyMode)}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
                  <div className="text-[11px] text-slate-400">누적 수익률</div>
                  <div
                    className={`text-lg font-bold mt-1 ${
                      activeVp.total_return_pct >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {activeVp.total_return_pct >= 0 ? "+" : ""}
                    {activeVp.total_return_pct.toFixed(2)}%
                  </div>
                  <div className="text-[10px] text-slate-400">
                    손익 {fmtUsd(activeVp.total_return_usd, privacyMode)}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
                  <div className="text-[11px] text-slate-400">가중 평균 ROIC</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                    {activeVp.health.weighted_roic != null
                      ? `${activeVp.health.weighted_roic}%`
                      : "-"}
                  </div>
                  <div className="text-[10px] text-slate-400">포트폴리오 자본효율</div>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
                  <div className="text-[11px] text-slate-400">가중 평균 FCF Yield</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                    {activeVp.health.weighted_fcf_yield != null
                      ? `${activeVp.health.weighted_fcf_yield}%`
                      : "-"}
                  </div>
                  <div className="text-[10px] text-slate-400">현금창출 수익률</div>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] text-slate-400">최대 섹터</div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
                      {activeVp.health.top_sector
                        ? `${activeVp.health.top_sector.name} (${activeVp.health.top_sector.weight}%)`
                        : "-"}
                    </div>
                  </div>
                  <button
                    onClick={() => void handleDeleteVp(activeVp.id)}
                    className="text-[11px] text-rose-500 hover:underline self-start mt-2 cursor-pointer"
                  >
                    이 포트 삭제
                  </button>
                </div>
              </div>

              {activeVp.health.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-3">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {activeVp.health.warnings.map((w, i) => (
                    <span key={i}>{w}</span>
                  ))}
                </div>
              )}

              {/* Performance Chart vs SPY */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-emerald-500" />
                    수익률 추이 vs S&amp;P 500 ({activeVp.benchmark_ticker})
                  </span>
                  {vpPerfLoading && (
                    <span className="text-[11px] text-slate-400">계산 중...</span>
                  )}
                </div>
                {vpPerf.length >= 2 ? (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={vpPerf}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
                        <YAxis
                          tick={{ fontSize: 10 }}
                          tickFormatter={(v) => `${v}%`}
                          width={46}
                        />
                        <Tooltip
                          formatter={(val: unknown) => [`${Number(val).toFixed(2)}%`, ""]}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line
                          type="monotone"
                          dataKey="portfolioReturnPct"
                          name={activeVp.name}
                          stroke="#10b981"
                          strokeWidth={2.2}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="benchmarkReturnPct"
                          name={`벤치마크 (${activeVp.benchmark_ticker})`}
                          stroke="#64748b"
                          strokeWidth={1.6}
                          strokeDasharray="4 4"
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="py-8 text-center text-xs text-slate-400">
                    거래 내역을 1건 이상 입력하고 2거래일 이상 경과하면 S&amp;P 500 대비 수익률 곡선이 표시됩니다. (과거 날짜로 매수 기록을 넣으면 즉시 백테스트 곡선이 그려집니다!)
                  </div>
                )}
              </div>

              {/* Add Transaction Form */}
              <form
                onSubmit={handleAddVpTx}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 flex flex-wrap items-end gap-2.5 text-xs"
              >
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">유형</span>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as "BUY" | "SELL" | "DIVIDEND")}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <option value="BUY">매수 (BUY)</option>
                    <option value="SELL">매도 (SELL)</option>
                    <option value="DIVIDEND">배당 (DIV)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">티커</span>
                  <input
                    type="text"
                    required
                    value={txTicker}
                    onChange={(e) => setTxTicker(e.target.value)}
                    placeholder="AAPL"
                    className="w-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5 uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">거래일</span>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">수량</span>
                  <input
                    type="number"
                    step="any"
                    required
                    value={txShares}
                    onChange={(e) => setTxShares(e.target.value)}
                    className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">단가 ($)</span>
                  <input
                    type="number"
                    step="any"
                    required
                    value={txPrice}
                    onChange={(e) => setTxPrice(e.target.value)}
                    placeholder="180.00"
                    className="w-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1 flex-1 min-w-[140px]">
                  <span className="text-[11px] text-slate-400 block">메모</span>
                  <input
                    type="text"
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                    placeholder="진입 근거"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  거래 기록
                </button>
              </form>

              {/* Holdings Table */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
                  보유 포지션 ({activeVp.holdings.length}종목)
                </div>
                {activeVp.holdings.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    아직 보유 중인 종목이 없습니다.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                          <th className="py-2.5 px-4 text-left">종목</th>
                          <th className="py-2.5 px-3 text-right">비중</th>
                          <th className="py-2.5 px-3 text-right">수량</th>
                          <th className="py-2.5 px-3 text-right">평단가</th>
                          <th className="py-2.5 px-3 text-right">현재가</th>
                          <th className="py-2.5 px-3 text-right">평가액</th>
                          <th className="py-2.5 px-3 text-right">수익률</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {activeVp.holdings.map((h) => (
                          <tr key={h.ticker}>
                            <td className="py-2.5 px-4">
                              <Link
                                href={`/stocks/${encodeURIComponent(h.ticker)}`}
                                className="font-bold text-slate-900 dark:text-white hover:text-emerald-500"
                              >
                                {h.ticker}
                              </Link>
                              <div className="text-[10px] text-slate-400">{h.company_name}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold">
                              {h.weight_pct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">{h.shares}</td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {fmtUsd(h.avg_cost)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold">
                              {fmtUsd(h.current_price)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {fmtUsd(h.market_value, privacyMode)}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-bold ${
                                h.gain_pct >= 0 ? "text-emerald-500" : "text-rose-500"
                              }`}
                            >
                              {h.gain_pct >= 0 ? "+" : ""}
                              {h.gain_pct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent Transactions */}
              {activeVp.transactions.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    최근 거래 원장 ({activeVp.transactions.length})
                  </div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {activeVp.transactions.slice(0, 20).map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between text-xs border border-slate-100 dark:border-slate-800/80 rounded-lg px-3 py-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-mono">{tx.trade_date}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              tx.tx_type === "BUY"
                                ? "bg-emerald-500/15 text-emerald-600"
                                : tx.tx_type === "SELL"
                                ? "bg-rose-500/15 text-rose-600"
                                : "bg-blue-500/15 text-blue-600"
                            }`}
                          >
                            {tx.tx_type}
                          </span>
                          <strong className="text-slate-900 dark:text-white">{tx.ticker}</strong>
                          <span className="text-slate-500">
                            {tx.shares}주 @ ${tx.price}
                          </span>
                          {tx.note && <span className="text-slate-400">· {tx.note}</span>}
                        </div>
                        <button
                          onClick={() => void handleDeleteVpTx(tx.id)}
                          className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PRICE & VALUATION ALERTS */}
      {activeTab === "alerts" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleCheckAlerts()}
                disabled={checkingAlerts}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingAlerts ? "animate-spin" : ""}`}
                />
                활성 알림 지금 점검하기
              </button>
              <button
                onClick={() => setAlertModalTarget({ ticker: "AAPL" })}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                새 알림 추가
              </button>
            </div>
            {alertCheckMsg && (
              <span className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {alertCheckMsg}
              </span>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden">
            {alerts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                등록된 알림이 없습니다. 워치리스트나 종목 상세 페이지에서 목표 주가, Forward P/E, FCF Yield, SEC 공시 알림을 추가해 보세요.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      <th className="py-3 px-4 text-left">종목</th>
                      <th className="py-3 px-3 text-left">조건</th>
                      <th className="py-3 px-3 text-right">현재 관측치</th>
                      <th className="py-3 px-3 text-center">상태</th>
                      <th className="py-3 px-3 text-left">메모</th>
                      <th className="py-3 px-3 text-right">관리</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {alerts.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                          <Link
                            href={`/stocks/${encodeURIComponent(a.ticker)}`}
                            className="hover:text-emerald-500"
                          >
                            {a.ticker}
                          </Link>
                        </td>
                        <td className="py-2.5 px-3">
                          {metricLabel(a.metric_type)}{" "}
                          {a.operator !== "event"
                            ? `${a.operator} ${a.threshold_value}`
                            : "(자동 감지)"}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {a.last_observed_value != null
                            ? a.last_observed_value
                            : a.metric_type === "price" && a.live_price != null
                            ? `$${a.live_price}`
                            : "-"}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {a.is_triggered ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                              조건 충족!
                            </span>
                          ) : a.is_active ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              감시 중
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-400">
                              일시중지
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{a.note || "-"}</td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              onClick={() => void handleToggleAlert(a)}
                              className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            >
                              {a.is_active ? "중지" : "켜기"}
                            </button>
                            <button
                              onClick={() => void handleDeleteAlert(a.id)}
                              className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REAL ACCOUNTS & PRINCIPLES (Existing AccountsPanel) */}
      {activeTab === "accounts" && (
        <AccountsPanel
          accounts={accounts}
          initialHoldings={initialHoldings}
          initialTransactions={initialTransactions}
          initialSettings={initialSettings}
          snapTradeReady={snapTradeReady}
        />
      )}

      {alertModalTarget && (
        <QuickAlertModal
          ticker={alertModalTarget.ticker}
          companyName={alertModalTarget.name}
          currentPrice={alertModalTarget.price}
          onClose={() => setAlertModalTarget(null)}
          onCreated={() => void loadAllData()}
        />
      )}
    </div>
  );
}
