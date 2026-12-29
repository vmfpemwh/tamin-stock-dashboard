"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Filter,
  Plus,
  X,
  Save,
  Trash2,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  LineChart,
  BookmarkPlus,
  Check,
  Sparkles,
  Download,
  RefreshCw,
  RotateCcw,
  Archive,
} from "lucide-react";
import {
  FilterOperator,
  formatScreenerValue,
  SCREENER_CATEGORIES,
  SCREENER_METRIC_MAP,
  SCREENER_METRICS,
  SCREENER_OPERATORS,
  SCREENER_VIEWS,
  ScreenerCategory,
  ScreenerConfig,
  ScreenerFilter,
  STRATEGY_TEMPLATES,
} from "@/lib/screener-metrics";

export interface SavedScreenRow {
  id: string;
  name: string;
  config_json: ScreenerConfig;
  updated_at?: string;
}

export interface ArchivedStockRow {
  id: string;
  ticker: string;
  name: string;
  exchange: string | null;
  sector: string | null;
  source_screen: string;
  saved_price: number | null;
  current_price?: number | null;
  change_since_save_pct?: number | null;
  saved_market_cap_m: number | null;
  snapshot_json: Record<string, number | null>;
  memo: string;
  created_at: string;
}

const DEFAULT_CONFIG: ScreenerConfig = {
  matchMode: "all",
  sectors: [],
  exchanges: [],
  filters: [
    { metric: "market_cap_m", op: "<", value: 1000 },
    { metric: "roic_5y_avg", op: ">", value: 15 },
    { metric: "fcf_yield", op: ">", value: 5 },
    { metric: "gross_margin", op: ">", value: 40 },
    { metric: "pe_vs_3y_avg_pct", op: "<", value: 50 },
  ],
  activeView: "tamin",
  sortBy: "roic_5y_avg",
  sortDir: "desc",
};

const EXCHANGES = ["NYSE", "NASDAQ", "AMEX"];

export function StockScreener({
  initialSavedScreens,
  availableSectors,
  initialUserStockStatus,
  initialArchive = [],
}: {
  initialSavedScreens: SavedScreenRow[];
  availableSectors: string[];
  initialUserStockStatus: Record<string, string>;
  initialArchive?: ArchivedStockRow[];
}) {
  const [savedScreens, setSavedScreens] =
    useState<SavedScreenRow[]>(initialSavedScreens);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(
    initialSavedScreens[0]?.id ?? null
  );
  const [config, setConfig] = useState<ScreenerConfig>(() => {
    const first = initialSavedScreens[0];
    return first?.config_json
      ? { ...DEFAULT_CONFIG, ...first.config_json }
      : { ...DEFAULT_CONFIG };
  });

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [totalUniverse, setTotalUniverse] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Watchlist status tracking
  const [userStockStatus, setUserStockStatus] = useState<
    Record<string, string>
  >(initialUserStockStatus);
  const [addingTicker, setAddingTicker] = useState<string | null>(null);

  // Archive tracking + row checkboxes for batch save
  const [archiveItems, setArchiveItems] =
    useState<ArchivedStockRow[]>(initialArchive);
  const [showArchiveTab, setShowArchiveTab] = useState(false);
  const [archivingTicker, setArchivingTicker] = useState<string | null>(null);
  const [batchArchiving, setBatchArchiving] = useState(false);
  const [selectedTickers, setSelectedTickers] = useState<string[]>([]);
  const [memoDrafts, setMemoDrafts] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const a of initialArchive) m[a.ticker] = a.memo || "";
    return m;
  });

  // Raw string input drafts for filters so clearing a box NEVER turns "" into "0" (fixes "03" bug!)
  const [filterInputs, setFilterInputs] = useState<
    Record<string, { v1?: string; v2?: string }>
  >({});

  function getFilterInputVal(
    idx: number,
    metric: string,
    slot: "v1" | "v2",
    numVal: number | null | undefined
  ): string {
    const k = `${idx}:${metric}`;
    const draft = filterInputs[k]?.[slot];
    if (draft !== undefined) return draft;
    if (numVal == null || !Number.isFinite(numVal)) return "";
    return String(numVal);
  }

  function handleFilterInputChange(
    idx: number,
    metric: string,
    slot: "v1" | "v2",
    raw: string
  ) {
    const k = `${idx}:${metric}`;
    setFilterInputs((prev) => ({
      ...prev,
      [k]: { ...(prev[k] ?? {}), [slot]: raw },
    }));
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed === "-" || trimmed === ".") {
      updateFilter(
        idx,
        slot === "v1" ? { value: Number.NaN } : { value2: null }
      );
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      updateFilter(idx, slot === "v1" ? { value: parsed } : { value2: parsed });
    }
  }

  function toggleRowSelection(ticker: string) {
    setSelectedTickers((prev) =>
      prev.includes(ticker)
        ? prev.filter((t) => t !== ticker)
        : [...prev, ticker]
    );
  }

  async function handleSaveResultsToArchive() {
    const targetRows =
      selectedTickers.length > 0
        ? rows.filter((r) => selectedTickers.includes(String(r.ticker)))
        : rows;
    if (targetRows.length === 0) {
      showToast("저장할 스크리너 결과가 없습니다.");
      return;
    }
    setBatchArchiving(true);
    try {
      const activeScreenName =
        savedScreens.find((s) => s.id === activeSavedId)?.name || "직접 조건";
      await Promise.all(
        targetRows.map((row) =>
          fetch("/api/screener/archive", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ticker: String(row.ticker ?? "").toUpperCase(),
              name: String(row.name ?? row.ticker ?? ""),
              exchange: row.exchange ?? null,
              sector: row.sector ?? null,
              source_screen: activeScreenName,
              saved_price: row.price != null ? Number(row.price) : null,
              saved_market_cap_m:
                row.market_cap_m != null ? Number(row.market_cap_m) : null,
              snapshot_json: {
                pe_ttm: row.pe_ttm != null ? Number(row.pe_ttm) : null,
                forward_pe: row.forward_pe != null ? Number(row.forward_pe) : null,
                fcf_yield: row.fcf_yield != null ? Number(row.fcf_yield) : null,
                roic_5y_avg:
                  row.roic_5y_avg != null ? Number(row.roic_5y_avg) : null,
                operating_margin_5y_avg:
                  row.operating_margin_5y_avg != null
                    ? Number(row.operating_margin_5y_avg)
                    : null,
                gross_margin:
                  row.gross_margin != null ? Number(row.gross_margin) : null,
                net_debt_to_ebitda:
                  row.net_debt_to_ebitda != null
                    ? Number(row.net_debt_to_ebitda)
                    : null,
                ev_ebitda: row.ev_ebitda != null ? Number(row.ev_ebitda) : null,
                piotroski_f:
                  row.piotroski_f != null ? Number(row.piotroski_f) : null,
              },
            }),
          })
        )
      );
      await refreshArchive();
      setSelectedTickers([]);
      showToast(
        `${targetRows.length}개 종목을 아카이브에 저장했습니다.`
      );
    } finally {
      setBatchArchiving(false);
    }
  }

  const archivedTickerSet = useMemo(
    () => new Set(archiveItems.map((a) => a.ticker.toUpperCase())),
    [archiveItems]
  );

  const refreshArchive = useCallback(async () => {
    try {
      const res = await fetch("/api/screener/archive");
      if (res.ok) {
        const j = await res.json();
        const list = (j.items ?? []) as ArchivedStockRow[];
        setArchiveItems(list);
        setMemoDrafts((prev) => {
          const next = { ...prev };
          for (const a of list) {
            if (!(a.ticker in next)) next[a.ticker] = a.memo || "";
          }
          return next;
        });
      }
    } catch {
      // ignore
    }
  }, []);

  async function handleToggleArchive(row: Record<string, unknown>) {
    const ticker = String(row.ticker ?? "").toUpperCase();
    if (!ticker) return;
    setArchivingTicker(ticker);
    try {
      if (archivedTickerSet.has(ticker)) {
        const res = await fetch(
          `/api/screener/archive?ticker=${encodeURIComponent(ticker)}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          setArchiveItems((prev) => prev.filter((a) => a.ticker !== ticker));
          showToast(`${ticker} 아카이브에서 제거했습니다.`);
        }
      } else {
        const activeScreenName =
          savedScreens.find((s) => s.id === activeSavedId)?.name || "직접 조건";
        const snapshot: Record<string, number | null> = {
          pe_ttm: row.pe_ttm != null ? Number(row.pe_ttm) : null,
          forward_pe: row.forward_pe != null ? Number(row.forward_pe) : null,
          fcf_yield: row.fcf_yield != null ? Number(row.fcf_yield) : null,
          roic_5y_avg: row.roic_5y_avg != null ? Number(row.roic_5y_avg) : null,
          operating_margin_5y_avg:
            row.operating_margin_5y_avg != null
              ? Number(row.operating_margin_5y_avg)
              : null,
          gross_margin: row.gross_margin != null ? Number(row.gross_margin) : null,
          net_debt_to_ebitda:
            row.net_debt_to_ebitda != null
              ? Number(row.net_debt_to_ebitda)
              : null,
          ev_ebitda: row.ev_ebitda != null ? Number(row.ev_ebitda) : null,
          piotroski_f: row.piotroski_f != null ? Number(row.piotroski_f) : null,
        };
        const res = await fetch("/api/screener/archive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ticker,
            name: String(row.name ?? ticker),
            exchange: row.exchange ?? null,
            sector: row.sector ?? null,
            source_screen: activeScreenName,
            saved_price: row.price != null ? Number(row.price) : null,
            saved_market_cap_m:
              row.market_cap_m != null ? Number(row.market_cap_m) : null,
            snapshot_json: snapshot,
          }),
        });
        if (res.ok) {
          await refreshArchive();
          showToast(`${ticker} 종목을 아카이브에 저장했습니다.`);
        }
      }
    } finally {
      setArchivingTicker(null);
    }
  }

  async function handleSaveArchiveMemo(ticker: string) {
    const memo = memoDrafts[ticker] ?? "";
    const res = await fetch("/api/screener/archive", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticker, memo }),
    });
    if (res.ok) {
      setArchiveItems((prev) =>
        prev.map((a) => (a.ticker === ticker ? { ...a, memo } : a))
      );
      showToast(`${ticker} 메모 저장 완료`);
    }
  }

  async function handleDeleteArchiveItem(ticker: string) {
    const res = await fetch(
      `/api/screener/archive?ticker=${encodeURIComponent(ticker)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setArchiveItems((prev) => prev.filter((a) => a.ticker !== ticker));
      showToast(`${ticker} 아카이브에서 삭제했습니다.`);
    }
  }

  // Filter Picker Modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<ScreenerCategory>("인기");
  const [pickerSearch, setPickerSearch] = useState("");

  // Strategy dropdown + Save modal
  const [strategyOpen, setStrategyOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const runQuery = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/screener/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchMode: config.matchMode,
          sectors: config.sectors,
          exchanges: config.exchanges,
          search,
          filters: config.filters,
          sortBy: config.sortBy,
          sortDir: config.sortDir,
          page,
          pageSize,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "스크리너 조회 실패");
      } else {
        setRows(Array.isArray(json.rows) ? json.rows : []);
        setTotalUniverse(Number(json.totalUniverse ?? 0));
        setMatchedCount(Number(json.matchedCount ?? 0));
        setUpdatedAt(json.updatedAt ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "네트워크 오류");
    } finally {
      setLoading(false);
    }
  }, [config, search, page, pageSize]);

  useEffect(() => {
    const timer = setTimeout(() => {
      runQuery();
    }, 180);
    return () => clearTimeout(timer);
  }, [runQuery]);

  // Active columns for table
  const visibleColumns = useMemo(() => {
    if (config.activeView === "summary") {
      const base = ["market_cap_m", "price"];
      const filterCols = config.filters
        .map((f) => f.metric)
        .filter((k) => !base.includes(k));
      return [...base, ...Array.from(new Set(filterCols))];
    }
    const view =
      SCREENER_VIEWS.find((v) => v.id === config.activeView) ??
      SCREENER_VIEWS[0];
    return view.columns;
  }, [config.activeView, config.filters]);

  function applySavedScreen(row: SavedScreenRow) {
    setActiveSavedId(row.id);
    setFilterInputs({});
    setSelectedTickers([]);
    setConfig({ ...DEFAULT_CONFIG, ...row.config_json });
    setPage(1);
  }

  function applyStrategy(tpl: (typeof STRATEGY_TEMPLATES)[number]) {
    setActiveSavedId(null);
    setFilterInputs({});
    setSelectedTickers([]);
    setConfig({ ...tpl.config });
    setStrategyOpen(false);
    setPage(1);
    showToast(`"${tpl.name}" 전략 조건을 적용했습니다.`);
  }

  function addFilter(metricKey: string) {
    const def = SCREENER_METRIC_MAP.get(metricKey);
    if (!def) return;
    setConfig((prev) => ({
      ...prev,
      filters: [
        ...prev.filters,
        {
          metric: def.key,
          op: def.defaultOp,
          value: def.defaultValue,
          value2: def.defaultOp === "between" ? def.defaultValue * 5 : null,
        },
      ],
    }));
    setPickerOpen(false);
    setPage(1);
  }

  function updateFilter(idx: number, patch: Partial<ScreenerFilter>) {
    setConfig((prev) => ({
      ...prev,
      filters: prev.filters.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
    }));
    setPage(1);
  }

  function removeFilter(idx: number) {
    setFilterInputs({});
    setConfig((prev) => ({
      ...prev,
      filters: prev.filters.filter((_, i) => i !== idx),
    }));
    setPage(1);
  }

  function toggleSector(sec: string) {
    setConfig((prev) => ({
      ...prev,
      sectors: prev.sectors.includes(sec)
        ? prev.sectors.filter((s) => s !== sec)
        : [...prev.sectors, sec],
    }));
    setPage(1);
  }

  function toggleExchange(ex: string) {
    setConfig((prev) => ({
      ...prev,
      exchanges: prev.exchanges.includes(ex)
        ? prev.exchanges.filter((e) => e !== ex)
        : [...prev.exchanges, ex],
    }));
    setPage(1);
  }

  function toggleSort(col: string) {
    setConfig((prev) => ({
      ...prev,
      sortBy: col,
      sortDir:
        prev.sortBy === col && prev.sortDir === "desc" ? "asc" : "desc",
    }));
    setPage(1);
  }

  async function handleSaveScreen(asNew: boolean) {
    const active = savedScreens.find((s) => s.id === activeSavedId);
    const targetName = asNew ? saveName.trim() : active?.name ?? saveName.trim();
    if (!targetName) {
      setSaveModalOpen(true);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/screener/saved", {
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
      } else if (json.screen) {
        setSavedScreens((prev) => {
          const exists = prev.some((s) => s.id === json.screen.id);
          return exists
            ? prev.map((s) => (s.id === json.screen.id ? json.screen : s))
            : [...prev, json.screen];
        });
        setActiveSavedId(json.screen.id);
        setSaveModalOpen(false);
        setSaveName("");
        showToast(`"${json.screen.name}" 스크리너를 저장했습니다.`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteScreen() {
    if (!activeSavedId) return;
    const active = savedScreens.find((s) => s.id === activeSavedId);
    if (!active) return;
    if (!confirm(`"${active.name}" 저장 스크리너를 삭제할까요?`)) return;
    const res = await fetch(`/api/screener/saved?id=${activeSavedId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      const remaining = savedScreens.filter((s) => s.id !== activeSavedId);
      setSavedScreens(remaining);
      setActiveSavedId(remaining[0]?.id ?? null);
      if (remaining[0]) applySavedScreen(remaining[0]);
      showToast(`"${active.name}" 삭제 완료`);
    }
  }

  async function handleQuickAddToWatchlist(row: Record<string, unknown>) {
    const ticker = String(row.ticker ?? "").toUpperCase();
    if (!ticker) return;
    setAddingTicker(ticker);
    try {
      const res = await fetch("/api/stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker,
          name: String(row.name ?? ticker),
          status: "Not started",
          industry: String(row.sector ?? row.industry ?? ""),
          country: String(row.country ?? "United States"),
        }),
      });
      if (res.ok) {
        setUserStockStatus((prev) => ({ ...prev, [ticker]: "Not started" }));
        showToast(`${ticker} 종목을 관심종목에 추가했습니다.`);
      } else {
        const j = await res.json().catch(() => ({}));
        showToast(j.error || "관심종목 추가 실패");
      }
    } finally {
      setAddingTicker(null);
    }
  }

  function handleExportCsv() {
    if (rows.length === 0) return;
    const headers = [
      "Ticker",
      "Name",
      "Exchange",
      "Sector",
      ...visibleColumns.map(
        (c) => SCREENER_METRIC_MAP.get(c)?.shortLabel ?? c
      ),
    ];
    const csvRows = rows.map((r) => [
      r.ticker ?? "",
      r.name ?? "",
      r.exchange ?? "",
      r.sector ?? "",
      ...visibleColumns.map((c) => r[c] ?? ""),
    ]);
    const csv = [headers, ...csvRows]
      .map((line) =>
        line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tamin-screener-page${page}.csv`;
    a.click();
  }

  // Modal filtered metrics
  const pickerMetrics = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return SCREENER_METRICS.filter((m) => {
      if (q) {
        return (
          m.label.toLowerCase().includes(q) ||
          m.shortLabel.toLowerCase().includes(q) ||
          m.key.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q)
        );
      }
      if (pickerCategory === "인기") return Boolean(m.popular);
      return m.category === pickerCategory;
    });
  }, [pickerCategory, pickerSearch]);

  const totalPages = Math.max(1, Math.ceil(matchedCount / pageSize));
  const matchPct =
    totalUniverse > 0 ? ((matchedCount / totalUniverse) * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 px-4 py-2.5 text-sm font-medium shadow-xl">
          {toast}
        </div>
      )}

      {/* Header & Saved Screens Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Filter className="w-5 h-5 text-emerald-500" />
              미국 전 종목 스크리너
            </h1>
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
              {matchedCount.toLocaleString()} / {totalUniverse.toLocaleString()}개 ({matchPct}%)
            </span>
            {updatedAt && (
              <span className="text-[11px] text-slate-400">
                갱신 {updatedAt.slice(0, 10)} · {SCREENER_METRICS.length}개 지표
              </span>
            )}
          </div>

          {/* Saved Screens + Strategy Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {savedScreens.map((sc) => {
              const active = sc.id === activeSavedId;
              return (
                <button
                  key={sc.id}
                  onClick={() => applySavedScreen(sc)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? "bg-emerald-500 text-slate-950 font-semibold"
                      : "bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  {sc.name}
                </button>
              );
            })}

            <div className="relative">
              <button
                onClick={() => setStrategyOpen((o) => !o)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                전략 템플릿
              </button>
              {strategyOpen && (
                <div className="absolute right-0 top-full mt-1 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] shadow-2xl z-40 p-1.5 space-y-1">
                  {STRATEGY_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.name}
                      onClick={() => applyStrategy(tpl)}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {tpl.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tpl.description}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={() => handleSaveScreen(false)}
              disabled={saving}
              title="현재 필터 조건 덮어쓰기 저장"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              조건 저장
            </button>
            <button
              onClick={() => {
                setSaveName("");
                setSaveModalOpen(true);
              }}
              title="새 이름으로 필터 조건 저장"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              새 조건
            </button>
            {activeSavedId && (
              <button
                onClick={handleDeleteScreen}
                title="저장 스크리너 삭제"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Builder Section */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
          {/* Universe & Match Mode Controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-[#0b0f18]">
              <button
                onClick={() => {
                  setConfig((p) => ({ ...p, matchMode: "all" }));
                  setPage(1);
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  config.matchMode === "all"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                모든 조건 (AND)
              </button>
              <button
                onClick={() => {
                  setConfig((p) => ({ ...p, matchMode: "any" }));
                  setPage(1);
                }}
                className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  config.matchMode === "any"
                    ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white"
                    : "text-slate-500"
                }`}
              >
                하나라도 (OR)
              </button>
            </div>

            {/* Exchange toggles */}
            <div className="flex items-center gap-1">
              {EXCHANGES.map((ex) => {
                const active = config.exchanges.includes(ex);
                return (
                  <button
                    key={ex}
                    onClick={() => toggleExchange(ex)}
                    className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer ${
                      active
                        ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold"
                        : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    {ex}
                  </button>
                );
              })}
            </div>

            {/* Sector dropdown/pills */}
            {availableSectors.length > 0 && (
              <div className="flex items-center gap-1 flex-wrap">
                {availableSectors.map((sec) => {
                  const active = config.sectors.includes(sec);
                  return (
                    <button
                      key={sec}
                      onClick={() => toggleSector(sec)}
                      className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer ${
                        active
                          ? "border-blue-500/60 bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold"
                          : "border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-slate-400"
                      }`}
                    >
                      {sec}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Numeric Filter Rows */}
          <div className="flex flex-wrap items-center gap-2">
            {config.filters.map((f, idx) => {
              const def = SCREENER_METRIC_MAP.get(f.metric);
              const unitSuffix =
                def?.unit === "pct"
                  ? "%"
                  : def?.unit === "usd_m"
                  ? "$M"
                  : def?.unit === "usd"
                  ? "$"
                  : def?.unit === "multiple"
                  ? "x"
                  : "";
              return (
                <div
                  key={`${f.metric}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1.5 text-xs"
                >
                  <span
                    title={def?.description}
                    className="font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {def?.shortLabel ?? f.metric}
                  </span>

                  <select
                    value={f.op}
                    onChange={(e) => {
                      const nextOp = e.target.value as FilterOperator;
                      updateFilter(idx, {
                        op: nextOp,
                        value2:
                          nextOp === "between"
                            ? f.value2 ?? Math.max(f.value * 5, f.value + 10)
                            : null,
                      });
                    }}
                    className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                  >
                    {SCREENER_OPERATORS.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    step={
                      f.metric === "market_cap_m" ||
                      f.metric === "enterprise_value_m"
                        ? 500
                        : "any"
                    }
                    value={getFilterInputVal(idx, f.metric, "v1", f.value)}
                    onChange={(e) =>
                      handleFilterInputChange(idx, f.metric, "v1", e.target.value)
                    }
                    onBlur={() => {
                      const k = `${idx}:${f.metric}`;
                      setFilterInputs((prev) => {
                        const next = { ...prev };
                        if (next[k]) delete next[k].v1;
                        return next;
                      });
                    }}
                    className="w-20 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-xs tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />

                  {f.op === "between" && (
                    <>
                      <span className="text-slate-400">~</span>
                      <input
                        type="number"
                        step={
                          f.metric === "market_cap_m" ||
                          f.metric === "enterprise_value_m"
                            ? 500
                            : "any"
                        }
                        value={getFilterInputVal(idx, f.metric, "v2", f.value2)}
                        onChange={(e) =>
                          handleFilterInputChange(
                            idx,
                            f.metric,
                            "v2",
                            e.target.value
                          )
                        }
                        onBlur={() => {
                          const k = `${idx}:${f.metric}`;
                          setFilterInputs((prev) => {
                            const next = { ...prev };
                            if (next[k]) delete next[k].v2;
                            return next;
                          });
                        }}
                        className="w-20 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-xs tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </>
                  )}

                  {unitSuffix && (
                    <span className="text-[11px] text-slate-400">
                      {unitSuffix}
                    </span>
                  )}

                  <button
                    onClick={() => removeFilter(idx)}
                    className="text-slate-400 hover:text-rose-500 cursor-pointer ml-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            <button
              onClick={() => {
                setPickerSearch("");
                setPickerOpen(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              재무 조건 추가 ({SCREENER_METRICS.length}종)
            </button>

            {(config.filters.length > 0 ||
              config.sectors.length > 0 ||
              config.exchanges.length > 0) && (
              <button
                onClick={() => {
                  setActiveSavedId(null);
                  setConfig((p) => ({
                    ...p,
                    filters: [],
                    sectors: [],
                    exchanges: [],
                  }));
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                초기화
              </button>
            )}
          </div>
        </div>
      </div>

      {/* View Tabs + Search + Results Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {SCREENER_VIEWS.map((v) => (
              <button
                key={v.id}
                onClick={() => {
                  setShowArchiveTab(false);
                  setConfig((p) => ({ ...p, activeView: v.id }));
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  !showArchiveTab && config.activeView === v.id
                    ? "bg-slate-900 dark:bg-slate-700 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {v.label}
              </button>
            ))}
            <button
              onClick={() => {
                setShowArchiveTab(true);
                void refreshArchive();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                showArchiveTab
                  ? "bg-amber-500 text-slate-950"
                  : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20"
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              아카이브 ({archiveItems.length})
            </button>
            {!showArchiveTab && rows.length > 0 && (
              <button
                onClick={() => void handleSaveResultsToArchive()}
                disabled={batchArchiving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {batchArchiving
                  ? "저장 중..."
                  : selectedTickers.length > 0
                  ? `선택 ${selectedTickers.length}종목 아카이브 저장`
                  : `현재 결과(${rows.length}) 아카이브 저장`}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2.5 py-1">
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="티커·기업명 검색..."
                className="bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none w-36"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              onClick={runQuery}
              disabled={loading}
              title="새로고침"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </button>

            <button
              onClick={handleExportCsv}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500">
            {error}
          </div>
        )}

        {/* Archive View OR Screener Results Table */}
        {showArchiveTab ? (
          <div className="space-y-3">
            {archiveItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                아카이브에 저장된 종목이 아직 없습니다. 스크리너 결과 행에서 &lsquo;저장&rsquo; 버튼을 눌러 후보 종목을 모아두세요.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="text-left py-2.5 pr-3 font-medium">종목</th>
                      <th className="text-left py-2.5 px-2.5 font-medium">발굴 스크리너 · 저장일</th>
                      <th className="text-right py-2.5 px-2.5 font-medium">저장가 → 현재가</th>
                      <th className="text-right py-2.5 px-2.5 font-medium">시총</th>
                      <th className="text-right py-2.5 px-2.5 font-medium">P/E</th>
                      <th className="text-right py-2.5 px-2.5 font-medium">FCF Yield</th>
                      <th className="text-right py-2.5 px-2.5 font-medium">5Y ROIC</th>
                      <th className="text-left py-2.5 px-2.5 font-medium min-w-[180px]">메모</th>
                      <th className="text-right py-2.5 pl-3 font-medium">바로가기</th>
                    </tr>
                  </thead>
                  <tbody>
                    {archiveItems.map((item) => {
                      const snap = item.snapshot_json || {};
                      const dbStatus = userStockStatus[item.ticker.toUpperCase()];
                      const chg = item.change_since_save_pct;
                      return (
                        <tr
                          key={item.ticker}
                          className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/35"
                        >
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/charts?ticker=${encodeURIComponent(item.ticker)}&preset=${encodeURIComponent("4지표 비교")}`}
                                className="font-bold text-slate-900 dark:text-white hover:text-emerald-500"
                              >
                                {item.ticker}
                              </Link>
                              {item.exchange && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                  {item.exchange}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {item.name}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 whitespace-nowrap">
                            <div className="text-slate-800 dark:text-slate-200 font-medium">
                              {item.source_screen || "직접 조건"}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {item.created_at?.slice(0, 10)}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            <div className="text-slate-900 dark:text-white">
                              {formatScreenerValue(item.saved_price, "usd")} →{" "}
                              {formatScreenerValue(
                                item.current_price ?? item.saved_price,
                                "usd"
                              )}
                            </div>
                            {chg != null && (
                              <div
                                className={`text-[11px] font-semibold ${
                                  chg >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                {chg >= 0 ? "+" : ""}
                                {chg.toFixed(1)}%
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                            {formatScreenerValue(item.saved_market_cap_m, "usd_m")}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums">
                            {formatScreenerValue(snap.pe_ttm, "multiple")}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums">
                            {formatScreenerValue(snap.fcf_yield, "pct")}
                          </td>
                          <td className="py-2.5 px-2.5 text-right tabular-nums">
                            {formatScreenerValue(snap.roic_5y_avg, "pct")}
                          </td>
                          <td className="py-2.5 px-2.5">
                            <input
                              value={memoDrafts[item.ticker] ?? ""}
                              onChange={(e) =>
                                setMemoDrafts((prev) => ({
                                  ...prev,
                                  [item.ticker]: e.target.value,
                                }))
                              }
                              onBlur={() => void handleSaveArchiveMemo(item.ticker)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder="메모 입력 후 Enter..."
                              className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2 py-1 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                            />
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Link
                                href={`/charts?ticker=${encodeURIComponent(item.ticker)}&preset=${encodeURIComponent("4지표 비교")}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 text-[11px] font-medium"
                              >
                                <LineChart className="w-3 h-3" />
                                4지표
                              </Link>
                              {dbStatus ? (
                                <Link
                                  href={`/stocks/${encodeURIComponent(item.ticker)}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                                >
                                  노트
                                </Link>
                              ) : (
                                <button
                                  onClick={() =>
                                    void handleQuickAddToWatchlist({
                                      ticker: item.ticker,
                                      name: item.name,
                                      sector: item.sector,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium cursor-pointer"
                                >
                                  + 관심
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  void handleDeleteArchiveItem(item.ticker)
                                }
                                title="아카이브에서 삭제"
                                className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
        <>
        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="text-left py-2.5 pr-3 font-medium sticky left-0 bg-white dark:bg-[#111622] z-10 min-w-[215px]">
                  <div className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={
                        rows.length > 0 &&
                        rows.every((r) =>
                          selectedTickers.includes(String(r.ticker))
                        )
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedTickers(rows.map((r) => String(r.ticker)));
                        } else {
                          setSelectedTickers([]);
                        }
                      }}
                      title="현재 페이지 전체 선택"
                      className="rounded accent-emerald-500 cursor-pointer"
                    />
                    <button
                      onClick={() => toggleSort("ticker")}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      종목
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </div>
                </th>
                {visibleColumns.map((colKey) => {
                  const def = SCREENER_METRIC_MAP.get(colKey);
                  const isSorted = config.sortBy === colKey;
                  return (
                    <th
                      key={colKey}
                      className="text-right py-2.5 px-2.5 font-medium whitespace-nowrap"
                    >
                      <button
                        onClick={() => toggleSort(colKey)}
                        title={def?.description}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer ${
                          isSorted
                            ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                            : ""
                        }`}
                      >
                        {def?.shortLabel ?? colKey}
                        {isSorted ? (
                          config.sortDir === "desc" ? (
                            <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUp className="w-3 h-3" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-40" />
                        )}
                      </button>
                    </th>
                  );
                })}
                <th className="text-right py-2.5 pl-3 font-medium whitespace-nowrap">
                  바로가기
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 2}
                    className="py-12 text-center text-slate-400"
                  >
                    스크리너 조건으로 전 종목 검색 중...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={visibleColumns.length + 2}
                    className="py-12 text-center text-slate-400"
                  >
                    조건에 맞는 종목이 없습니다. 필터 기준을 조금 완화해 보세요.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const ticker = String(r.ticker ?? "");
                  const name = String(r.name ?? "");
                  const sector = String(r.sector ?? "");
                  const exchange = String(r.exchange ?? "");
                  const dbStatus = userStockStatus[ticker.toUpperCase()];

                  return (
                    <tr
                      key={ticker}
                      className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-2.5 pr-3 sticky left-0 bg-white dark:bg-[#111622] z-10">
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={selectedTickers.includes(ticker)}
                            onChange={() => toggleRowSelection(ticker)}
                            className="mt-1 rounded accent-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/charts?ticker=${encodeURIComponent(ticker)}&preset=${encodeURIComponent("4지표 비교")}`}
                                className="font-bold text-slate-900 dark:text-white hover:text-emerald-500"
                              >
                                {ticker}
                              </Link>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                {exchange}
                              </span>
                              {dbStatus === "Holding" && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                                  보유
                                </span>
                              )}
                              {dbStatus && dbStatus !== "Holding" && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-300 font-medium">
                                  관심
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                              {name}
                              {sector ? ` · ${sector}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>

                      {visibleColumns.map((colKey) => {
                        const def = SCREENER_METRIC_MAP.get(colKey);
                        const raw = r[colKey];
                        const num =
                          raw != null && Number.isFinite(Number(raw))
                            ? Number(raw)
                            : null;
                        const isReturnCol = colKey.startsWith("return_");
                        const colorClass = isReturnCol
                          ? num != null && num > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : num != null && num < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-500"
                          : "text-slate-900 dark:text-slate-100";

                        return (
                          <td
                            key={colKey}
                            className={`py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap ${colorClass}`}
                          >
                            {def ? formatScreenerValue(num, def.unit) : "-"}
                          </td>
                        );
                      })}

                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => void handleToggleArchive(r)}
                            disabled={archivingTicker === ticker}
                            title={
                              archivedTickerSet.has(ticker.toUpperCase())
                                ? "아카이브에서 제거"
                                : "아카이브에 저장"
                            }
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                              archivedTickerSet.has(ticker.toUpperCase())
                                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                                : "bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-300 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            <Archive className="w-3 h-3" />
                            {archivedTickerSet.has(ticker.toUpperCase())
                              ? "저장됨"
                              : "저장"}
                          </button>
                          <Link
                            href={`/charts?ticker=${encodeURIComponent(ticker)}&preset=${encodeURIComponent("4지표 비교")}`}
                            title="4지표 비교 차트 열기"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 text-[11px] font-medium"
                          >
                            <LineChart className="w-3 h-3" />
                            4지표
                          </Link>
                          {dbStatus ? (
                            <Link
                              href={`/stocks/${encodeURIComponent(ticker)}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                            >
                              <Check className="w-3 h-3 text-emerald-500" />
                              노트
                            </Link>
                          ) : (
                            <button
                              onClick={() => handleQuickAddToWatchlist(r)}
                              disabled={addingTicker === ticker}
                              title="관심종목 DB에 1클릭 추가"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium cursor-pointer disabled:opacity-40"
                            >
                              <BookmarkPlus className="w-3 h-3" />
                              {addingTicker === ticker ? "..." : "관심"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span>
              총 {matchedCount.toLocaleString()}개 중{" "}
              {matchedCount === 0
                ? 0
                : (page - 1) * pageSize + 1}
              ~{Math.min(page * pageSize, matchedCount)} 표시
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-2 py-0.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value={20}>20행</option>
              <option value={30}>30행</option>
              <option value={50}>50행</option>
              <option value={100}>100행</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              이전
            </button>
            <span className="px-2 tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              다음
            </button>
          </div>
        </div>
        </>
        )}
      </div>

      {/* Add Filter Category Modal */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                재무 필터 추가 ({SCREENER_METRICS.length}개 지표)
              </h3>
              <button
                onClick={() => setPickerOpen(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f18] px-3 py-1.5">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="지표 검색 (예: ROIC, FCF, CAGR, Piotroski, 52주, 자사주...)"
                  autoFocus
                  className="bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none w-full"
                />
              </div>

              {!pickerSearch.trim() && (
                <div className="flex flex-wrap gap-1">
                  {SCREENER_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setPickerCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                        pickerCategory === cat
                          ? "bg-emerald-500 text-slate-950 font-semibold"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {pickerMetrics.map((m) => (
                <button
                  key={m.key}
                  onClick={() => addFilter(m.key)}
                  className="text-left p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 hover:bg-emerald-500/5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {m.label}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                      {m.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {m.description}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Save Screen Modal */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              스크리너 프리셋 저장
            </h3>
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="예: 스몰캡 퀄리티 가치주"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveScreen(true);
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
                onClick={() => handleSaveScreen(true)}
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
