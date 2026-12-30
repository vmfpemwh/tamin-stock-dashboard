"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  GitCompare,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface PeerStockRow {
  ticker: string;
  name: string;
  sector: string | null;
  industry: string | null;
  price: number | null;
  market_cap_m: number | null;
  pe_ttm: number | null;
  forward_pe: number | null;
  ev_ebitda: number | null;
  ev_fcf: number | null;
  fcf_yield: number | null;
  roic: number | null;
  roic_5y_avg: number | null;
  operating_margin: number | null;
  operating_margin_5y_avg: number | null;
  gross_margin: number | null;
  revenue_cagr_3y: number | null;
  eps_cagr_3y: number | null;
  net_debt_to_ebitda: number | null;
  debt_to_equity: number | null;
  piotroski_f: number | null;
  dividend_yield: number | null;
  return_1y_pct: number | null;
}

interface ProTipItem {
  id: string;
  tone: "bull" | "bear" | "neutral";
  headline: string;
  whatItMeans: string;
  metricLabel: string;
  unit: string;
  peerAverage: number | null;
  peerBars: Array<{ ticker: string; value: number; isTarget: boolean }>;
}

interface PeersInsightsPayload {
  target: PeerStockRow;
  peers: PeerStockRow[];
  sectorCohortSize: number;
  overallScore: number;
  overallGrade: string;
  factorGrades: Array<{
    key: string;
    label: string;
    score: number;
    grade: string;
  }>;
  contextBars: Array<{
    key: string;
    label: string;
    unit: string;
    value: number | null;
    sectorMedian: number | null;
    percentileVsIndustry: number | null;
    hist5yAvg: number | null;
  }>;
  proTips: ProTipItem[];
}

const COMPARE_VIEWS: Record<
  string,
  { label: string; cols: Array<{ key: keyof PeerStockRow; label: string; fmt: "pct" | "x" | "mcap" | "num" }> }
> = {
  tamin: {
    label: "타민 뷰",
    cols: [
      { key: "market_cap_m", label: "시총", fmt: "mcap" },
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
      { key: "ev_fcf", label: "EV/FCF", fmt: "x" },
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

const SCATTER_AXES: Array<{ key: keyof PeerStockRow; label: string }> = [
  { key: "forward_pe", label: "Forward P/E (x)" },
  { key: "roic", label: "ROIC (%)" },
  { key: "operating_margin", label: "영업이익률 (%)" },
  { key: "fcf_yield", label: "FCF Yield (%)" },
  { key: "revenue_cagr_3y", label: "매출 3년 CAGR (%)" },
  { key: "ev_ebitda", label: "EV/EBITDA (x)" },
];

function gradePillClass(grade: string): string {
  if (grade.startsWith("A"))
    return "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40";
  if (grade.startsWith("B"))
    return "bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30";
  if (grade.startsWith("C"))
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30";
  return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30";
}

function fmtCell(v: unknown, fmt: "pct" | "x" | "mcap" | "num"): string {
  if (v == null || v === "") return "-";
  const n = Number(v);
  if (!Number.isFinite(n)) return "-";
  if (fmt === "pct") return `${n.toFixed(1)}%`;
  if (fmt === "x") return `${n.toFixed(1)}x`;
  if (fmt === "mcap") return n >= 1000 ? `$${(n / 1000).toFixed(1)}B` : `$${n.toFixed(0)}M`;
  return String(Math.round(n));
}

export function PeersCompareTab({ ticker }: { ticker: string }) {
  const { businessOwnerMode } = useDashboardPreferences();
  const [data, setData] = useState<PeersInsightsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [customPeers, setCustomPeers] = useState<string[] | null>(null);
  const [peerInput, setPeerInput] = useState("");
  const [viewKey, setViewKey] = useState("tamin");
  const [xAxisKey, setXAxisKey] = useState<keyof PeerStockRow>("forward_pe");
  const [yAxisKey, setYAxisKey] = useState<keyof PeerStockRow>("roic");
  const [activeTip, setActiveTip] = useState<ProTipItem | null>(null);

  async function fetchInsights(peerList: string[] | null) {
    setLoading(true);
    setError(null);
    try {
      const qs =
        peerList && peerList.length > 0
          ? `?peers=${encodeURIComponent(peerList.join(","))}`
          : "";
      const res = await fetch(
        `/api/stocks/${encodeURIComponent(ticker)}/peers-insights${qs}`
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "경쟁사 비교 데이터를 불러오지 못했습니다.");
      }
      const j = (await res.json()) as PeersInsightsPayload;
      setData(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchInsights(customPeers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker, customPeers]);

  function handleAddPeer(e: React.FormEvent) {
    e.preventDefault();
    const sym = peerInput.trim().toUpperCase();
    if (!sym || sym === ticker.toUpperCase()) return;
    const base = customPeers ?? data?.peers.map((p) => p.ticker) ?? [];
    if (!base.includes(sym)) {
      setCustomPeers([...base, sym]);
    }
    setPeerInput("");
  }

  function handleRemovePeer(sym: string) {
    const base = customPeers ?? data?.peers.map((p) => p.ticker) ?? [];
    setCustomPeers(base.filter((p) => p !== sym));
  }

  const allRows = useMemo(
    () => (data ? [data.target, ...data.peers] : []),
    [data]
  );

  const scatterData = useMemo(() => {
    return allRows
      .map((r) => {
        const xv = r[xAxisKey] != null ? Number(r[xAxisKey]) : null;
        const yv = r[yAxisKey] != null ? Number(r[yAxisKey]) : null;
        if (xv == null || yv == null || !Number.isFinite(xv) || !Number.isFinite(yv)) {
          return null;
        }
        return {
          ticker: r.ticker,
          name: r.name,
          x: Number(xv.toFixed(1)),
          y: Number(yv.toFixed(1)),
          z: Math.max(40, Math.min(600, Math.sqrt(Math.max(100, Number(r.market_cap_m ?? 1000))) * 4)),
          isTarget: r.ticker === ticker.toUpperCase(),
        };
      })
      .filter(Boolean) as Array<{
      ticker: string;
      name: string;
      x: number;
      y: number;
      z: number;
      isTarget: boolean;
    }>;
  }, [allRows, xAxisKey, yAxisKey, ticker]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-8 text-center text-xs text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-500" />
        4,798개 미국 상장사 유니버스에서 동종 업계 경쟁사·백분위·ProTips 진단을 계산하는 중...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-6 text-xs text-amber-700 dark:text-amber-300">
        {error || "데이터를 찾을 수 없습니다."}
      </div>
    );
  }

  const cols = COMPARE_VIEWS[viewKey]?.cols ?? COMPARE_VIEWS.tamin.cols;
  const xLabel = SCATTER_AXES.find((a) => a.key === xAxisKey)?.label ?? String(xAxisKey);
  const yLabel = SCATTER_AXES.find((a) => a.key === yAxisKey)?.label ?? String(yAxisKey);

  return (
    <div className="space-y-5">
      {/* Row 1: 5-Axis Factor Grades + ProTips Auto-Diagnosis */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 5-Axis Factor Grades (SA + GuruFocus Style) */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-emerald-500" />
                5축 퀄리티 스코어카드
              </h3>
              <p className="text-[11px] text-slate-400">
                {data.target.sector || "전체"} 섹터 {data.sectorCohortSize}개 기업 대비 상대 백분위
              </p>
            </div>
            <div className="text-right">
              <span
                className={`inline-block px-2.5 py-1 rounded-xl text-sm font-bold ${gradePillClass(
                  data.overallGrade
                )}`}
              >
                {data.overallGrade} ({data.overallScore})
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {data.factorGrades.map((fg) => (
              <div key={fg.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    {fg.label}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      상위 {Math.max(1, 100 - fg.score)}%
                    </span>
                    <span
                      className={`inline-block w-8 text-center py-0.5 rounded-md text-[11px] font-bold ${gradePillClass(
                        fg.grade
                      )}`}
                    >
                      {fg.grade}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      fg.score >= 70
                        ? "bg-emerald-500"
                        : fg.score >= 45
                        ? "bg-amber-500"
                        : "bg-rose-500"
                    }`}
                    style={{ width: `${Math.max(6, fg.score)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Clickable Rule-Based ProTips (InvestingPro Style) */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-emerald-500" />
              ProTips 핵심 시그널 (클릭 시 경쟁사 근거 차트)
            </h3>
            <span className="text-[11px] text-slate-400">SEC 재무 룰 엔진</span>
          </div>

          {data.proTips.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              특이 시그널이 감지되지 않았습니다.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {data.proTips.map((tip) => (
                <button
                  key={tip.id}
                  onClick={() => setActiveTip(tip)}
                  className={`w-full text-left rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    tip.tone === "bull"
                      ? "border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                      : tip.tone === "bear"
                      ? "border-rose-500/25 bg-rose-500/5 hover:bg-rose-500/10 text-rose-800 dark:text-rose-200"
                      : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {tip.tone === "bull" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                    <span className="font-medium truncate">{tip.headline}</span>
                  </div>
                  <span className="text-[10px] opacity-70 shrink-0">근거 보기 →</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Vs Industry & Vs 5Y History Context Bars (GuruFocus Style) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          동종 업계 및 5년 평균 대비 상대 위치 (Vs Industry · Vs 5Y History)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.contextBars.map((cb) => {
            const hideForOwner =
              businessOwnerMode &&
              (cb.key === "forward_pe" || cb.key === "fcf_yield");
            return (
              <div
                key={cb.key}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-medium">{cb.label}</span>
                  <span className="font-bold font-mono text-slate-900 dark:text-white">
                    {hideForOwner
                      ? "—"
                      : cb.value != null
                      ? `${cb.value}${cb.unit}`
                      : "-"}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      (cb.percentileVsIndustry ?? 50) >= 65
                        ? "bg-emerald-500"
                        : (cb.percentileVsIndustry ?? 50) >= 35
                        ? "bg-amber-500"
                        : "bg-rose-500"
                    }`}
                    style={{
                      width: `${Math.max(5, cb.percentileVsIndustry ?? 50)}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>
                    섹터 중앙값:{" "}
                    {hideForOwner
                      ? "—"
                      : cb.sectorMedian != null
                      ? `${cb.sectorMedian}${cb.unit}`
                      : "-"}
                  </span>
                  <span>
                    {cb.hist5yAvg != null
                      ? `자사 5Y 평균 ${cb.hist5yAvg}${cb.unit}`
                      : cb.percentileVsIndustry != null
                      ? `백분위 ${cb.percentileVsIndustry}%`
                      : ""}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Row 3: Editable Peers + Valuation vs Quality Scatter + Shared View Comparison Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <GitCompare className="w-4 h-4 text-emerald-500" />
              경쟁사 (Peers / Comps) 비교
            </h3>
            <p className="text-[11px] text-slate-400">
              {data.target.industry || data.target.sector || "미국 상장사"} 기준 시가총액 근접 기업을 자동 매칭했습니다.
            </p>
          </div>

          <form onSubmit={handleAddPeer} className="flex items-center gap-1.5">
            <input
              type="text"
              value={peerInput}
              onChange={(e) => setPeerInput(e.target.value)}
              placeholder="피어 티커 추가 (예: MSFT)"
              className="w-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs uppercase"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              추가
            </button>
          </form>
        </div>

        {/* Peer Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40">
            {data.target.ticker} (기준)
          </span>
          {data.peers.map((p) => (
            <span
              key={p.ticker}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              {p.ticker}
              <button
                onClick={() => handleRemovePeer(p.ticker)}
                className="text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {customPeers && (
            <button
              onClick={() => setCustomPeers(null)}
              className="text-[11px] text-slate-400 hover:text-emerald-500 underline ml-1 cursor-pointer"
            >
              자동 피어 복원
            </button>
          )}
        </div>

        {/* Interactive Valuation vs Quality Bubble Scatter (InvestingPro Compare Style) */}
        {!businessOwnerMode && scatterData.length >= 2 && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">
                경쟁사 포지셔닝 버블 차트 (크기 = 시가총액)
              </span>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">X축</span>
                <select
                  value={String(xAxisKey)}
                  onChange={(e) => setXAxisKey(e.target.value as keyof PeerStockRow)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                >
                  {SCATTER_AXES.map((a) => (
                    <option key={String(a.key)} value={String(a.key)}>
                      {a.label}
                    </option>
                  ))}
                </select>
                <span className="text-slate-400">Y축</span>
                <select
                  value={String(yAxisKey)}
                  onChange={(e) => setYAxisKey(e.target.value as keyof PeerStockRow)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                >
                  {SCATTER_AXES.map((a) => (
                    <option key={String(a.key)} value={String(a.key)}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 20, bottom: 16, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={xLabel}
                    tick={{ fontSize: 10 }}
                    label={{
                      value: xLabel,
                      position: "insideBottom",
                      offset: -8,
                      fontSize: 10,
                      fill: "#94a3b8",
                    }}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={yLabel}
                    tick={{ fontSize: 10 }}
                    width={46}
                  />
                  <ZAxis type="number" dataKey="z" range={[60, 420]} />
                  <Tooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    content={({ payload }) => {
                      const pt = payload?.[0]?.payload as
                        | { ticker: string; name: string; x: number; y: number }
                        | undefined;
                      if (!pt) return null;
                      return (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-lg">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {pt.ticker} · {pt.name}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {xLabel}: <strong>{pt.x}</strong>
                          </div>
                          <div className="text-slate-500">
                            {yLabel}: <strong>{pt.y}</strong>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Scatter data={scatterData}>
                    {scatterData.map((entry) => (
                      <Cell
                        key={entry.ticker}
                        fill={entry.isTarget ? "#10b981" : "#64748b"}
                        fillOpacity={entry.isTarget ? 0.9 : 0.55}
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Shared View Tabs + Side-by-Side Table */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 text-xs">
            {Object.entries(COMPARE_VIEWS).map(([k, v]) => (
              <button
                key={k}
                onClick={() => setViewKey(k)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                  viewKey === k
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold border border-emerald-500/30"
                    : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <Link
            href="/charts"
            className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            멀티 차트에서 추이 비교 →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                <th className="py-2.5 px-3 text-left">종목</th>
                {!businessOwnerMode && <th className="py-2.5 px-3 text-right">주가</th>}
                {cols.map((c) => (
                  <th key={String(c.key)} className="py-2.5 px-3 text-right">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {allRows.map((row) => {
                const isTarget = row.ticker === data.target.ticker;
                return (
                  <tr
                    key={row.ticker}
                    className={
                      isTarget
                        ? "bg-emerald-500/10 font-semibold"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    }
                  >
                    <td className="py-2.5 px-3">
                      <Link
                        href={`/stocks/${encodeURIComponent(row.ticker)}`}
                        className="font-bold text-slate-900 dark:text-white hover:text-emerald-500 inline-flex items-center gap-1"
                      >
                        {row.ticker}
                        <ArrowUpRight className="w-3 h-3" />
                      </Link>
                      <div className="text-[10px] text-slate-400 truncate max-w-[150px]">
                        {row.name}
                      </div>
                    </td>
                    {!businessOwnerMode && (
                      <td className="py-2.5 px-3 text-right font-mono">
                        {row.price != null ? `$${Number(row.price).toFixed(2)}` : "-"}
                      </td>
                    )}
                    {cols.map((c) => {
                      const hideVal =
                        businessOwnerMode &&
                        [
                          "market_cap_m",
                          "pe_ttm",
                          "forward_pe",
                          "ev_ebitda",
                          "ev_fcf",
                          "fcf_yield",
                        ].includes(String(c.key));
                      return (
                        <td
                          key={String(c.key)}
                          className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-200"
                        >
                          {hideVal ? "—" : fmtCell(row[c.key], c.fmt)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ProTip Drill-Down Modal (What It Means + Peer Benchmarks Chart!) */}
      {activeTip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeTip.tone === "bull" ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                )}
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeTip.headline}
                </h4>
              </div>
              <button
                onClick={() => setActiveTip(null)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3.5 space-y-1">
              <div className="text-[11px] font-semibold text-slate-500">
                투자 관점 의미 (What It Means)
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {activeTip.whatItMeans}
              </p>
            </div>

            {activeTip.peerBars.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    동종 경쟁사 비교 ({activeTip.metricLabel})
                  </span>
                  {activeTip.peerAverage != null && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                      피어 평균: {activeTip.peerAverage}
                      {activeTip.unit}
                    </span>
                  )}
                </div>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={activeTip.peerBars}
                      layout="vertical"
                      margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis
                        type="category"
                        dataKey="ticker"
                        tick={{ fontSize: 11, fontWeight: 600 }}
                        width={54}
                      />
                      <Tooltip
                        formatter={(val: unknown) => [
                          `${Number(val).toFixed(1)}${activeTip.unit}`,
                          activeTip.metricLabel,
                        ]}
                      />
                      {activeTip.peerAverage != null && (
                        <ReferenceLine
                          x={activeTip.peerAverage}
                          stroke="#f59e0b"
                          strokeDasharray="4 4"
                        />
                      )}
                      <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                        {activeTip.peerBars.map((entry) => (
                          <Cell
                            key={entry.ticker}
                            fill={entry.isTarget ? "#10b981" : "#64748b"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
