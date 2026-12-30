"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  Flame,
  RefreshCw,
  Search,
  Sparkles,
  Users,
} from "lucide-react";

interface GuruPreviewHolding {
  ticker: string | null;
  issuer_name: string;
  weight: number;
  action: string;
}

interface GuruCardItem {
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
  updated_at?: string | null;
  top_holdings?: GuruPreviewHolding[];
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

interface ConsensusItem {
  ticker: string;
  issuer_name: string;
  holders: Array<{
    slug: string;
    name: string;
    weight: number;
    action: string;
  }>;
  buyAddCount: number;
  newCount: number;
  totalValueUsd: number;
}

function fmtAum(v: number | null | undefined): string {
  if (!v || !Number.isFinite(v)) return "-";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(0)}M`;
  return `$${v.toLocaleString()}`;
}

export function GurusDirectory() {
  const [gurus, setGurus] = useState<GuruCardItem[]>([]);
  const [consensus, setConsensus] = useState<ConsensusItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<"gurus" | "consensus">("gurus");
  const [styleFilter, setStyleFilter] = useState<string>("ALL");
  const [query, setQuery] = useState("");

  async function loadGurus(): Promise<GuruCardItem[]> {
    setLoading(true);
    try {
      const res = await fetch("/api/gurus");
      if (res.ok) {
        const j = await res.json();
        const list = (j.gurus ?? []) as GuruCardItem[];
        setGurus(list);
        setConsensus(j.consensus ?? []);
        return list;
      }
    } finally {
      setLoading(false);
    }
    return [];
  }

  useEffect(() => {
    let active = true;
    loadGurus().then(async (list) => {
      if (!active || list.length === 0) return;
      const staleThresholdMs = 7 * 24 * 3600 * 1000;
      const maxPeriod = list
        .map((g) => g.latest_period_end || "")
        .sort()
        .reverse()[0];
      const needsSync = list.filter(
        (g) =>
          !g.latest_filed_at ||
          !g.updated_at ||
          (maxPeriod && g.latest_period_end && g.latest_period_end < maxPeriod && g.slug !== "michael-burry" && g.slug !== "howard-marks") ||
          Date.now() - new Date(g.updated_at).getTime() > staleThresholdMs
      );
      if (needsSync.length === 0) return;

      // Auto-sync stale or missing gurus silently without requiring manual clicks
      setSyncing(true);
      setSyncMsg(
        `최신 SEC 13F-HR 공시 자동 확인 중 (${needsSync.length}명)...`
      );
      try {
        const loops = Math.min(4, Math.ceil(needsSync.length / 6));
        for (let i = 0; i < loops && active; i++) {
          await fetch("/api/gurus/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ batchSize: 6 }),
          });
          if (active) await loadGurus();
        }
        if (active) setSyncMsg("최신 SEC EDGAR 13F 공시가 자동 반영되었습니다.");
      } catch {
        // ignore silent background sync error
      } finally {
        if (active) setSyncing(false);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSyncBatch() {
    setSyncing(true);
    setSyncMsg("SEC EDGAR Form 13F-HR XML 최신 공시를 수집하는 중...");
    try {
      const res = await fetch("/api/gurus/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchSize: 6 }),
      });
      const j = await res.json();
      if (!res.ok) {
        setSyncMsg(j.error || "동기화 실패");
      } else {
        setSyncMsg(
          `구루 ${j.syncedCount ?? 0}명 13F 공시 동기화 완료${
            j.errors?.length ? ` (오류 ${j.errors.length}건)` : ""
          }. 미동기화 구루가 남아 있으면 한 번 더 눌러 주세요.`
        );
        await loadGurus();
      }
    } catch {
      setSyncMsg("네트워크 오류가 발생했습니다.");
    } finally {
      setSyncing(false);
    }
  }

  const filteredGurus = useMemo(() => {
    const q = query.trim().toLowerCase();
    return gurus.filter((g) => {
      if (styleFilter !== "ALL" && g.style_tag !== styleFilter) return false;
      if (!q) return true;
      const inMeta =
        g.name.toLowerCase().includes(q) ||
        g.firm_name.toLowerCase().includes(q) ||
        g.bio.toLowerCase().includes(q);
      const inHoldings = (g.top_holdings ?? []).some(
        (h) =>
          (h.ticker ?? "").toLowerCase().includes(q) ||
          h.issuer_name.toLowerCase().includes(q)
      );
      return inMeta || inHoldings;
    });
  }, [gurus, styleFilter, query]);

  const syncedCount = gurus.filter((g) => Boolean(g.latest_filed_at)).length;
  const latestPeriodGlobal = useMemo(() => {
    const periods = gurus
      .map((g) => g.latest_period_end)
      .filter((p): p is string => Boolean(p))
      .sort()
      .reverse();
    return periods[0] ?? null;
  }, [gurus]);
  const latestSyncedAtGlobal = useMemo(() => {
    const times = gurus
      .map((g) => g.updated_at)
      .filter((t): t is string => Boolean(t))
      .sort()
      .reverse();
    return times[0] ?? null;
  }, [gurus]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-500" />
            슈퍼투자자 13F 트래커
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            SEC EDGAR Form 13F-HR 공식 XML 자동 동기화 ({syncedCount}/{gurus.length}명) · 최신 기준 분기{" "}
            <strong className="text-slate-700 dark:text-slate-200">
              {formatQuarter(latestPeriodGlobal)}
            </strong>{" "}
            · 최종 갱신{" "}
            <strong className="text-slate-700 dark:text-slate-200">
              {formatCtTime(latestSyncedAtGlobal)}
            </strong>
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            SEC 13F는 매 분기 종료 후 최대 45일 이내 공시되며, 페이지 접속 시 미갱신·오래된 공시는 자동 최신화됩니다.
          </p>
        </div>

        <button
          onClick={() => void handleSyncBatch()}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-500/50 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium px-3 py-2 text-xs cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "SEC 13F 자동 동기화 중..." : "수동 즉시 재확인"}
        </button>
      </div>

      {syncMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{syncMsg}</span>
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTab("gurus")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === "gurus"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            슈퍼투자자 디렉토리 ({gurus.length})
          </button>
          <button
            onClick={() => setTab("consensus")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === "consensus"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            컨센서스 중복 보유 ({consensus.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="구루 이름 또는 티커 검색 (예: AAPL)"
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs w-56"
            />
          </div>
          {tab === "gurus" && (
            <div className="flex flex-wrap items-center gap-1">
              {["ALL", "Value", "Concentrated", "GARP", "Activist", "Growth", "Macro"].map(
                (st) => (
                  <button
                    key={st}
                    onClick={() => setStyleFilter(st)}
                    className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                      styleFilter === st
                        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 font-semibold"
                        : "border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {st === "ALL" ? "전체" : st}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </div>

      {/* TAB 1: GURU CARDS */}
      {tab === "gurus" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading ? (
            <div className="col-span-full py-12 text-center text-xs text-slate-400">
              구루 목록을 불러오는 중...
            </div>
          ) : (
            filteredGurus.map((g) => (
              <Link
                key={g.id}
                href={`/gurus/${encodeURIComponent(g.slug)}`}
                className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] hover:border-emerald-500/50 p-4 flex flex-col justify-between gap-3 transition-all"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-emerald-500 transition-colors flex items-center gap-1">
                        {g.name}
                        <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {g.firm_name}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                      {g.style_tag}
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {g.bio}
                  </p>

                  {/* KPI Row */}
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                      <div className="text-[10px] text-slate-400">13F 운용액</div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {fmtAum(g.aum_usd)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                      <div className="text-[10px] text-slate-400">Top 10 집중도</div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {g.top10_weight_pct != null ? `${g.top10_weight_pct}%` : "-"}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                      <div className="text-[10px] text-slate-400">신규 매수</div>
                      <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        {g.new_positions_count != null ? `${g.new_positions_count}종목` : "-"}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Top Holdings Preview Pills */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/70">
                  {g.top_holdings && g.top_holdings.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {g.top_holdings.slice(0, 4).map((h, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200"
                        >
                          <strong>{h.ticker || h.issuer_name.slice(0, 8)}</strong>
                          <span className="text-slate-400">{h.weight.toFixed(1)}%</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400">
                      상단 &quot;SEC 13F 최신 동기화&quot;를 눌러 공시를 불러오세요.
                    </div>
                  )}
                  {g.latest_filed_at && (
                    <div className="text-[10px] text-slate-400 flex justify-between">
                      <span>기준 {formatQuarter(g.latest_period_end)}</span>
                      <span>공시 {g.latest_filed_at}</span>
                    </div>
                  )}
                </div>
              </Link>
            ))
          )}
        </div>
      )}

      {/* TAB 2: CONSENSUS PICKS */}
      {tab === "consensus" && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden">
          {consensus.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              먼저 &quot;SEC 13F 최신 동기화&quot;로 구루 데이터를 불러오면 2명 이상이 동시에 보유·매수한 컨센서스 종목이 자동 집계됩니다.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-900/50">
                    <th className="py-3 px-4 text-left">종목</th>
                    <th className="py-3 px-3 text-center">보유 구루 수</th>
                    <th className="py-3 px-3 text-center">최근 분기 신규/추가</th>
                    <th className="py-3 px-3 text-right">합산 보유액</th>
                    <th className="py-3 px-4 text-left">보유 슈퍼투자자 (포트 비중 · 액션)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {consensus
                    .filter(
                      (c) =>
                        !query.trim() ||
                        c.ticker.toLowerCase().includes(query.trim().toLowerCase()) ||
                        c.issuer_name.toLowerCase().includes(query.trim().toLowerCase())
                    )
                    .map((c) => (
                      <tr
                        key={c.ticker}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 px-4">
                          <Link
                            href={`/stocks/${encodeURIComponent(c.ticker)}`}
                            className="font-bold text-slate-900 dark:text-white hover:text-emerald-500 inline-flex items-center gap-1"
                          >
                            {c.ticker}
                            <ArrowUpRight className="w-3 h-3" />
                          </Link>
                          <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                            {c.issuer_name}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center font-bold text-slate-900 dark:text-white">
                          {c.holders.length}명
                        </td>
                        <td className="py-3 px-3 text-center">
                          {c.buyAddCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                              <Sparkles className="w-3 h-3" />
                              {c.buyAddCount}명 매수
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                          {fmtAum(c.totalValueUsd)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {c.holders.map((h) => (
                              <Link
                                key={h.slug}
                                href={`/gurus/${encodeURIComponent(h.slug)}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border border-slate-200 dark:border-slate-700 hover:border-emerald-500/40"
                              >
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {h.name.split(" ")[0]}
                                </span>
                                <span className="text-slate-400">{h.weight.toFixed(1)}%</span>
                                {(h.action === "NEW" || h.action === "ADD") && (
                                  <span className="text-emerald-500 font-bold">
                                    {h.action}
                                  </span>
                                )}
                              </Link>
                            ))}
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
  );
}
