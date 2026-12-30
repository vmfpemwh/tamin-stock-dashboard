"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BookmarkPlus,
  Briefcase,
  CheckCircle2,
  Download,
  RefreshCw,
} from "lucide-react";

interface GuruInfo {
  id: string;
  slug: string;
  name: string;
  firm_name: string;
  cik: string;
  style_tag: string;
  bio: string;
  aum_usd: number | null;
  holdings_count: number | null;
  top10_weight_pct: number | null;
  new_positions_count: number | null;
  latest_period_end: string | null;
  latest_filed_at: string | null;
  prev_period_end: string | null;
  updated_at?: string | null;
}

function formatQuarter(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  const [y, m] = dateStr.split("-");
  const mn = Number(m);
  if (!y || !mn) return dateStr;
  const q = mn <= 3 ? "Q1" : mn <= 6 ? "Q2" : mn <= 9 ? "Q3" : "Q4";
  return `${y} ${q} (${dateStr})`;
}

function formatCtTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")} CT`;
}

interface GuruHoldingRow {
  id: string;
  ticker: string | null;
  cusip: string;
  issuer_name: string;
  shares: number;
  value_usd: number;
  portfolio_weight_pct: number;
  prev_shares: number;
  shares_change_pct: number | null;
  action_type: "NEW" | "ADD" | "TRIM" | "HOLD" | "SOLD";
  est_avg_price: number | null;
  current_price: number | null;
}

function fmtAum(v: number | null | undefined): string {
  if (!v || !Number.isFinite(v)) return "-";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  return `$${v.toLocaleString()}`;
}

function actionBadge(action: string) {
  switch (action) {
    case "NEW":
      return "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40";
    case "ADD":
      return "bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30";
    case "TRIM":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30";
    case "SOLD":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30";
    default:
      return "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400";
  }
}

export function GuruDetailView({ slug }: { slug: string }) {
  const [guru, setGuru] = useState<GuruInfo | null>(null);
  const [holdings, setHoldings] = useState<GuruHoldingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [actionFilter, setActionFilter] = useState<string>("ACTIVE");
  const [toast, setToast] = useState<string | null>(null);

  async function loadDetail(): Promise<GuruInfo | null> {
    setLoading(true);
    try {
      const res = await fetch(`/api/gurus/${encodeURIComponent(slug)}`);
      if (res.ok) {
        const j = await res.json();
        setGuru(j.guru);
        setHoldings(j.holdings ?? []);
        return j.guru as GuruInfo;
      }
    } finally {
      setLoading(false);
    }
    return null;
  }

  useEffect(() => {
    let active = true;
    loadDetail().then(async (g) => {
      if (!active || !g) return;
      const stale =
        !g.latest_filed_at ||
        !g.updated_at ||
        Date.now() - new Date(g.updated_at).getTime() > 7 * 24 * 3600 * 1000;
      if (stale) {
        setSyncing(true);
        try {
          const r = await fetch("/api/gurus/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug }),
          });
          if (r.ok && active) {
            await loadDetail();
          }
        } finally {
          if (active) setSyncing(false);
        }
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  async function handleSyncSingle() {
    setSyncing(true);
    setToast(null);
    try {
      const res = await fetch("/api/gurus/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      if (res.ok) {
        setToast("SEC EDGAR 최신 13F-HR 공시를 반영했습니다.");
        await loadDetail();
      }
    } finally {
      setSyncing(false);
    }
  }

  async function handleCopyToWatchlist() {
    if (!guru) return;
    const topTickers = holdings
      .filter((h) => h.action_type !== "SOLD" && h.ticker)
      .slice(0, 15)
      .map((h) => ({ ticker: h.ticker!, company_name: h.issuer_name }));
    if (topTickers.length === 0) return;

    const res = await fetch("/api/watchlists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${guru.firm_name} Top ${topTickers.length}`,
        description: `13F 기준일 ${guru.latest_period_end ?? ""} 복제 워치리스트`,
        items: topTickers,
      }),
    });
    if (res.ok) {
      setToast(
        `"${guru.firm_name}" 상위 ${topTickers.length}개 종목을 워치리스트로 복사했습니다. (/portfolios?tab=watchlists)`
      );
    }
  }

  async function handleCopyToVirtualPortfolio() {
    if (!guru) return;
    const activeTop = holdings
      .filter(
        (h) =>
          h.action_type !== "SOLD" &&
          h.ticker &&
          (h.current_price || h.est_avg_price)
      )
      .slice(0, 10);
    if (activeTop.length === 0) return;

    const totalWeight = activeTop.reduce((s, h) => s + h.portfolio_weight_pct, 0) || 100;
    const initialCash = 100000;
    const today = new Date().toISOString().slice(0, 10);
    const transactions = activeTop.map((h) => {
      const alloc = (initialCash * h.portfolio_weight_pct) / totalWeight;
      const price = h.current_price ?? h.est_avg_price ?? 100;
      return {
        ticker: h.ticker!,
        company_name: h.issuer_name,
        tx_type: "BUY",
        trade_date: today,
        shares: Number((alloc / price).toFixed(4)),
        price,
        note: `${guru.firm_name} 13F 비중 복제 (${h.portfolio_weight_pct.toFixed(1)}%)`,
      };
    });

    const res = await fetch("/api/virtual-portfolios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${guru.firm_name} Top 10 복제`,
        description: `13F (${guru.latest_period_end ?? ""}) 비중 기반 $100,000 가상 포트폴리오`,
        mode: "basket",
        initial_cash: initialCash,
        source_label: `13F:${guru.slug}`,
        transactions,
      }),
    });
    if (res.ok) {
      setToast(
        `"$100,000 ${guru.firm_name} Top 10" 가상 포트폴리오를 생성했습니다. (/portfolios?tab=virtual)`
      );
    }
  }

  function handleExportCsv() {
    if (!guru) return;
    const headers = [
      "Ticker",
      "Issuer",
      "CUSIP",
      "Action",
      "WeightPct",
      "ValueUSD",
      "Shares",
      "PrevShares",
      "SharesChangePct",
      "EstAvgPrice",
    ];
    const lines = [
      headers.join(","),
      ...holdings.map((h) =>
        [
          h.ticker ?? "",
          `"${(h.issuer_name ?? "").replace(/"/g, '""')}"`,
          h.cusip,
          h.action_type,
          h.portfolio_weight_pct,
          h.value_usd,
          h.shares,
          h.prev_shares,
          h.shares_change_pct ?? "",
          h.est_avg_price ?? "",
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${guru.slug}-13f-${guru.latest_period_end ?? "latest"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filtered = useMemo(() => {
    if (actionFilter === "ACTIVE") {
      return holdings.filter((h) => h.action_type !== "SOLD");
    }
    if (actionFilter === "ALL") return holdings;
    return holdings.filter((h) => h.action_type === actionFilter);
  }, [holdings, actionFilter]);

  if (loading) {
    return (
      <div className="p-10 text-center text-xs text-slate-400">
        구루 13F 포트폴리오를 불러오는 중...
      </div>
    );
  }

  if (!guru) {
    return (
      <div className="p-8 text-center text-sm text-rose-500">
        해당 슈퍼투자자 정보를 찾을 수 없습니다.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/gurus"
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-emerald-500"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            구루 13F 목록으로
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {guru.name}
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              {guru.style_tag}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {guru.firm_name} · SEC CIK {guru.cik} · {guru.bio}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
              기준 분기: {formatQuarter(guru.latest_period_end)}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
              SEC 공시일: {guru.latest_filed_at ?? "-"}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium">
              대시보드 최종 갱신: {formatCtTime(guru.updated_at)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleCopyToWatchlist()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-emerald-500/40 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-emerald-500" />
            워치리스트로 복사
          </button>
          <button
            onClick={() => void handleCopyToVirtualPortfolio()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-blue-500/40 cursor-pointer"
          >
            <Briefcase className="w-3.5 h-3.5 text-blue-500" />
            가상 포트폴리오 복제
          </button>
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            onClick={() => void handleSyncSingle()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            13F 갱신
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 4 KPI Cards (TIKR Style) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
          <div className="text-[11px] text-slate-400">13F 신고 운용액</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
            {fmtAum(guru.aum_usd)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            기준 분기 {guru.latest_period_end ?? "-"}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
          <div className="text-[11px] text-slate-400">총 보유 종목 수</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
            {guru.holdings_count ?? 0}개
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            공시일 {guru.latest_filed_at ?? "-"}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
          <div className="text-[11px] text-slate-400">상위 10종목 집중도</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
            {guru.top10_weight_pct != null ? `${guru.top10_weight_pct}%` : "-"}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            높을수록 확신 집중 투자
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
          <div className="text-[11px] text-slate-400">직전 분기 대비 신규 편입</div>
          <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {guru.new_positions_count ?? 0}종목
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            비교 분기 {guru.prev_period_end ?? "-"}
          </div>
        </div>
      </div>

      {/* Action Filters */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {[
          ["ACTIVE", "현재 보유 전체"],
          ["NEW", "신규 매수 (NEW)"],
          ["ADD", "비중 확대 (ADD)"],
          ["TRIM", "비중 축소 (TRIM)"],
          ["SOLD", "전량 매도 (SOLD)"],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setActionFilter(k)}
            className={`px-3 py-1.5 rounded-lg cursor-pointer ${
              actionFilter === k
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {/* Holdings Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            표시할 보유 종목이 없습니다. 우측 상단 &quot;13F 갱신&quot; 버튼을 눌러 SEC 공시를 불러오세요.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-3 px-4 text-left">종목</th>
                  <th className="py-3 px-3 text-center">분기 액션</th>
                  <th className="py-3 px-3 text-right">포트폴리오 비중</th>
                  <th className="py-3 px-3 text-right">보유 평가액</th>
                  <th className="py-3 px-3 text-right">보유 주식수</th>
                  <th className="py-3 px-3 text-right">QoQ 주식수 변화</th>
                  <th className="py-3 px-3 text-right">분기말 기준가 / 현재가</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {filtered.map((h) => {
                  const pctSince =
                    h.est_avg_price &&
                    h.est_avg_price > 0 &&
                    h.current_price != null
                      ? ((h.current_price - h.est_avg_price) / h.est_avg_price) * 100
                      : null;
                  return (
                    <tr
                      key={h.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 px-4">
                        {h.ticker ? (
                          <Link
                            href={`/stocks/${encodeURIComponent(h.ticker)}`}
                            className="font-bold text-slate-900 dark:text-white hover:text-emerald-500 inline-flex items-center gap-1"
                          >
                            {h.ticker}
                            <ArrowUpRight className="w-3 h-3" />
                          </Link>
                        ) : (
                          <span className="font-semibold text-slate-500">{h.cusip}</span>
                        )}
                        <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                          {h.issuer_name}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${actionBadge(
                            h.action_type
                          )}`}
                        >
                          {h.action_type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500"
                              style={{
                                width: `${Math.min(100, h.portfolio_weight_pct * 2.5)}%`,
                              }}
                            />
                          </div>
                          <span className="font-mono font-bold text-slate-900 dark:text-white w-12">
                            {h.portfolio_weight_pct.toFixed(2)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200">
                        {fmtAum(h.value_usd)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                        {h.shares.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {h.action_type === "NEW" ? (
                          <span className="text-emerald-500">신규 편입</span>
                        ) : h.action_type === "SOLD" ? (
                          <span className="text-rose-500">-100%</span>
                        ) : h.shares_change_pct != null ? (
                          <span
                            className={
                              h.shares_change_pct > 0
                                ? "text-emerald-500"
                                : h.shares_change_pct < 0
                                ? "text-rose-500"
                                : "text-slate-400"
                            }
                          >
                            {h.shares_change_pct > 0 ? "+" : ""}
                            {h.shares_change_pct.toFixed(1)}%
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        <span className="text-slate-500">
                          {h.est_avg_price != null ? `$${h.est_avg_price.toFixed(1)}` : "-"}
                        </span>
                        {h.current_price != null && (
                          <>
                            <span className="mx-1 text-slate-400">→</span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              ${h.current_price.toFixed(1)}
                            </span>
                            {pctSince != null && (
                              <span
                                className={`ml-1 text-[10px] ${
                                  pctSince >= 0 ? "text-emerald-500" : "text-rose-500"
                                }`}
                              >
                                ({pctSince >= 0 ? "+" : ""}
                                {pctSince.toFixed(0)}%)
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
