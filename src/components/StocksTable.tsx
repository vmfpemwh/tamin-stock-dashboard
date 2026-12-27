"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpDown,
  Check,
  Filter,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { StockRecord, StockStatus } from "@/lib/types";
import { formatCurrency, formatMultiple, formatPct } from "@/lib/format";

const STATUS_TABS: Array<{ key: "ALL" | StockStatus; label: string }> = [
  { key: "ALL", label: "전체" },
  { key: "Holding", label: "보유 (Holding)" },
  { key: "In Research", label: "리서치 중" },
  { key: "Not started", label: "관심종목" },
  { key: "Sold", label: "매도 완료" },
];

type SortKey =
  | "priority"
  | "circle"
  | "roic"
  | "fcf_yield"
  | "forward_pe"
  | "ticker"
  | "status";

const SORT_LABELS: Record<SortKey, string> = {
  priority: "우선순위",
  circle: "능력범위",
  roic: "ROIC",
  fcf_yield: "FCF Yield",
  forward_pe: "Forward P/E",
  ticker: "티커 (A-Z)",
  status: "상태",
};

function InteractiveScoreBar({
  value,
  activeColor,
  onChange,
}: {
  value: number | null;
  activeColor: string;
  onChange: (next: number | null) => void;
}) {
  return (
    <div
      className="inline-flex items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            title={`${n}점으로 변경 (같은 점수 클릭 시 해제)`}
            onClick={() => onChange(value === n ? null : n)}
            className={`h-2.5 w-3.5 rounded-sm cursor-pointer transition-transform hover:scale-110 ${
              value != null && n <= value
                ? activeColor
                : "bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700"
            }`}
          />
        ))}
      </div>
      <span className="text-xs tabular-nums text-slate-500 w-3 text-right">
        {value ?? "-"}
      </span>
    </div>
  );
}

export function StocksTable({ initialStocks }: { initialStocks: StockRecord[] }) {
  const router = useRouter();
  const [stocks, setStocks] = useState<StockRecord[]>(initialStocks);
  const [statusFilter, setStatusFilter] = useState<"ALL" | StockStatus>("ALL");
  const [query, setQuery] = useState("");

  // Notion-style Filter & Sort toggles
  const [showFilterBar, setShowFilterBar] = useState(false);
  const [showSortBar, setShowSortBar] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>("ALL");
  const [industryFilter, setIndustryFilter] = useState<string>("ALL");
  const [minPriority, setMinPriority] = useState<number>(0);
  const [minCircle, setMinCircle] = useState<number>(0);
  const [sortKey, setSortKey] = useState<SortKey>("priority");
  const [sortAsc, setSortAsc] = useState(false);

  // Inline save toast
  const [savedNotice, setSavedNotice] = useState("");

  // Add Stock modal
  const [showAdd, setShowAdd] = useState(false);
  const [newTicker, setNewTicker] = useState("");
  const [newName, setNewName] = useState("");
  const [newStatus, setNewStatus] = useState<StockStatus>("In Research");
  const [newOneLiner, setNewOneLiner] = useState("");
  const [savingAdd, setSavingAdd] = useState(false);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const st of stocks) st.tags.forEach((t) => s.add(t));
    return ["ALL", ...Array.from(s).sort()];
  }, [stocks]);

  const allIndustries = useMemo(() => {
    const s = new Set<string>();
    for (const st of stocks) if (st.industry) s.add(st.industry);
    return ["ALL", ...Array.from(s).sort()];
  }, [stocks]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: stocks.length };
    for (const st of stocks) map[st.status] = (map[st.status] || 0) + 1;
    return map;
  }, [stocks]);

  const activeFilterCount =
    (tagFilter !== "ALL" ? 1 : 0) +
    (industryFilter !== "ALL" ? 1 : 0) +
    (minPriority > 0 ? 1 : 0) +
    (minCircle > 0 ? 1 : 0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const statusRank: Record<StockStatus, number> = {
      Holding: 0,
      "In Research": 1,
      "Not started": 2,
      Sold: 3,
    };

    const list = stocks.filter((st) => {
      if (statusFilter !== "ALL" && st.status !== statusFilter) return false;
      if (tagFilter !== "ALL" && !st.tags.includes(tagFilter)) return false;
      if (industryFilter !== "ALL" && st.industry !== industryFilter)
        return false;
      if (minPriority > 0 && (st.research_priority ?? 0) < minPriority)
        return false;
      if (minCircle > 0 && (st.circle_of_competence ?? 0) < minCircle)
        return false;
      if (q) {
        const hay =
          `${st.ticker} ${st.name} ${st.one_liner} ${st.industry}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "ticker") return a.ticker.localeCompare(b.ticker) * dir;
      if (sortKey === "status")
        return (statusRank[a.status] - statusRank[b.status]) * dir;
      const getVal = (s: StockRecord): number => {
        if (sortKey === "priority") return s.research_priority ?? -1;
        if (sortKey === "circle") return s.circle_of_competence ?? -1;
        if (sortKey === "roic") return s.metrics?.roic ?? -999;
        if (sortKey === "fcf_yield") return s.metrics?.fcf_yield ?? -999;
        if (sortKey === "forward_pe") return s.metrics?.forward_pe ?? 9999;
        return 0;
      };
      return (getVal(a) - getVal(b)) * dir;
    });
  }, [
    stocks,
    statusFilter,
    tagFilter,
    industryFilter,
    minPriority,
    minCircle,
    query,
    sortKey,
    sortAsc,
  ]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(key === "ticker" || key === "forward_pe" || key === "status");
    }
  }

  async function inlinePatch(ticker: string, patch: Partial<StockRecord>) {
    // Optimistic update
    setStocks((prev) =>
      prev.map((s) => (s.ticker === ticker ? { ...s, ...patch } : s))
    );
    const res = await fetch(`/api/stocks/${ticker}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setSavedNotice(`${ticker} 업데이트됨`);
      setTimeout(() => setSavedNotice(""), 2000);
    }
  }

  async function handleAddStock(e: React.FormEvent) {
    e.preventDefault();
    if (!newTicker.trim()) return;
    setSavingAdd(true);
    try {
      const res = await fetch("/api/stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: newTicker.trim().toUpperCase(),
          name: newName.trim() || newTicker.trim().toUpperCase(),
          status: newStatus,
          one_liner: newOneLiner.trim(),
          research_priority: 4,
          circle_of_competence: 3,
        }),
      });
      if (res.ok) {
        const { stock } = await res.json();
        setStocks((prev) => [stock, ...prev]);
        setShowAdd(false);
        setNewTicker("");
        setNewName("");
        setNewOneLiner("");
        router.push(`/stocks/${stock.ticker}`);
      }
    } finally {
      setSavingAdd(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            보유 · 관심종목 데이터베이스
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            표 안에서 상태·우선순위·능력범위를 클릭해 바로 바꿀 수 있습니다.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {savedNotice}
            </span>
          )}
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            종목 추가
          </button>
        </div>
      </div>

      {/* Status tabs + Notion-style Filter/Sort toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setStatusFilter(t.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === t.key
                  ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/40"
              }`}
            >
              {t.label}
              <span className="ml-1.5 text-[11px] text-slate-400 tabular-nums">
                {counts[t.key] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowFilterBar((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
              showFilterBar || activeFilterCount > 0
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
                : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60"
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            필터
            {activeFilterCount > 0 && (
              <span className="px-1.5 rounded-full bg-emerald-500 text-slate-950 font-bold text-[10px]">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setShowSortBar((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors ${
              showSortBar
                ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35"
                : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            정렬: {SORT_LABELS[sortKey]} {sortAsc ? "↑" : "↓"}
          </button>
        </div>
      </div>

      {/* Expandable Notion-style Filter Panel */}
      {showFilterBar && (
        <div className="rounded-xl border card-surface p-3.5 flex flex-wrap items-center gap-2.5 text-xs">
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            {allTags.map((tg) => (
              <option key={tg} value={tg}>
                {tg === "ALL" ? "태그: 전체" : `태그: #${tg}`}
              </option>
            ))}
          </select>

          <select
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            {allIndustries.map((ind) => (
              <option key={ind} value={ind}>
                {ind === "ALL" ? "산업: 전체" : `산업: ${ind}`}
              </option>
            ))}
          </select>

          <select
            value={minPriority}
            onChange={(e) => setMinPriority(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            <option value={0}>우선순위: 전체</option>
            <option value={5}>우선순위: 5점만</option>
            <option value={4}>우선순위: 4점 이상</option>
            <option value={3}>우선순위: 3점 이상</option>
          </select>

          <select
            value={minCircle}
            onChange={(e) => setMinCircle(Number(e.target.value))}
            className="rounded-lg border border-slate-200 dark:border-slate-700 subtle-surface px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
          >
            <option value={0}>능력범위: 전체</option>
            <option value={5}>능력범위: 5점만</option>
            <option value={4}>능력범위: 4점 이상</option>
            <option value={3}>능력범위: 3점 이상</option>
          </select>

          {activeFilterCount > 0 && (
            <button
              onClick={() => {
                setTagFilter("ALL");
                setIndustryFilter("ALL");
                setMinPriority(0);
                setMinCircle(0);
              }}
              className="ml-auto inline-flex items-center gap-1 text-slate-500 hover:text-rose-500 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              필터 초기화
            </button>
          )}
        </div>
      )}

      {/* Expandable Notion-style Sort Panel */}
      {showSortBar && (
        <div className="rounded-xl border card-surface p-3.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">정렬 기준:</span>
          {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
            <button
              key={k}
              onClick={() => toggleSort(k)}
              className={`px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                sortKey === k
                  ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40 font-medium"
                  : "border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50"
              }`}
            >
              {SORT_LABELS[k]} {sortKey === k ? (sortAsc ? "↑" : "↓") : ""}
            </button>
          ))}
        </div>
      )}

      {/* Quick Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="티커, 기업명, 산업, 한줄 설명으로 빠른 검색..."
          className="w-full rounded-lg border card-surface pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
        />
      </div>

      {/* Database Table */}
      <div className="rounded-xl border card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 subtle-surface">
                <th className="py-3 px-4 font-medium">
                  <button
                    onClick={() => toggleSort("ticker")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    종목 ({filtered.length}) <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium">상태 (클릭 변경)</th>
                <th className="py-3 px-3 font-medium">
                  <button
                    onClick={() => toggleSort("priority")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    우선순위 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium">
                  <button
                    onClick={() => toggleSort("circle")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    능력범위 <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">현재가</th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    onClick={() => toggleSort("roic")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    ROIC <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 font-medium text-right">
                  <button
                    onClick={() => toggleSort("fcf_yield")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    FCF Yield <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-4 font-medium text-right">
                  <button
                    onClick={() => toggleSort("forward_pe")}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Fwd P/E <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 text-xs">
              {filtered.map((st) => (
                <tr
                  key={st.ticker}
                  onClick={() => router.push(`/stocks/${st.ticker}`)}
                  className="hover:bg-slate-100/70 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4">
                    <Link
                      href={`/stocks/${st.ticker}`}
                      className="block"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {st.ticker}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {st.name}
                        </span>
                        {st.tags.slice(0, 2).map((tg) => (
                          <span
                            key={tg}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                          >
                            {tg}
                          </span>
                        ))}
                      </div>
                      {st.one_liner && (
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                          {st.one_liner}
                        </p>
                      )}
                    </Link>
                  </td>

                  {/* Inline Status Select */}
                  <td
                    className="py-3 px-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <select
                      value={st.status}
                      onChange={(e) =>
                        void inlinePatch(st.ticker, {
                          status: e.target.value as StockStatus,
                        })
                      }
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer border focus:outline-none ${
                        st.status === "Holding"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                          : st.status === "In Research"
                          ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30"
                          : st.status === "Sold"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <option value="Holding">Holding</option>
                      <option value="In Research">In Research</option>
                      <option value="Not started">Not started</option>
                      <option value="Sold">Sold</option>
                    </select>
                  </td>

                  {/* Inline Priority Bar */}
                  <td className="py-3 px-3">
                    <InteractiveScoreBar
                      value={st.research_priority}
                      activeColor="bg-emerald-500"
                      onChange={(next) =>
                        void inlinePatch(st.ticker, { research_priority: next })
                      }
                    />
                  </td>

                  {/* Inline Circle of Competence Bar */}
                  <td className="py-3 px-3">
                    <InteractiveScoreBar
                      value={st.circle_of_competence}
                      activeColor="bg-violet-500"
                      onChange={(next) =>
                        void inlinePatch(st.ticker, {
                          circle_of_competence: next,
                        })
                      }
                    />
                  </td>

                  <td className="py-3 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200 font-medium">
                    {formatCurrency(st.metrics?.price)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200">
                    {formatPct(st.metrics?.roic)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-slate-800 dark:text-slate-200">
                    {formatPct(st.metrics?.fcf_yield)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-800 dark:text-slate-200">
                    {formatMultiple(st.metrics?.forward_pe)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Stock Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div className="w-full max-w-md rounded-2xl border card-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                새 종목 추가
              </h2>
              <button
                onClick={() => setShowAdd(false)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddStock} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    티커 (필수)
                  </label>
                  <input
                    required
                    value={newTicker}
                    onChange={(e) => setNewTicker(e.target.value)}
                    placeholder="예: COST"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-3 py-2 text-xs text-slate-900 dark:text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    상태
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as StockStatus)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="In Research">In Research</option>
                    <option value="Not started">Not started</option>
                    <option value="Holding">Holding</option>
                    <option value="Sold">Sold</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  기업명
                </label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="예: Costco Wholesale"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  한줄 요약
                </label>
                <input
                  value={newOneLiner}
                  onChange={(e) => setNewOneLiner(e.target.value)}
                  placeholder="사업 모델 핵심 한 줄"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-500 cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={savingAdd}
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  {savingAdd ? "저장 중..." : "추가하고 열기"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
