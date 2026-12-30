"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Calculator,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface ModelHubItem {
  id: string;
  ticker: string;
  company_name: string;
  title: string;
  model_mode: "guided" | "dcf" | "badolato";
  saved_price: number | null;
  current_price: number | null;
  fair_value_bear: number | null;
  fair_value_base: number | null;
  fair_value_bull: number | null;
  implied_irr_pct: number | null;
  margin_of_safety_pct: number | null;
  live_margin_of_safety_pct: number | null;
  live_upside_pct: number | null;
  reverse_dcf_growth_pct: number | null;
  discount_rate_pct: number | null;
  notes: string;
  updated_at: string;
}

function fmtUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  return `$${v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ModelHub() {
  const router = useRouter();
  const { businessOwnerMode } = useDashboardPreferences();
  const [models, setModels] = useState<ModelHubItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<"mos" | "irr" | "updated">("mos");
  const [newTicker, setNewTicker] = useState("");

  async function fetchModels() {
    setLoading(true);
    try {
      const res = await fetch("/api/models");
      if (res.ok) {
        const j = await res.json();
        setModels(j.models ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchModels();
  }, []);

  const sorted = useMemo(() => {
    const arr = [...models];
    if (sortBy === "mos") {
      arr.sort(
        (a, b) =>
          (b.live_margin_of_safety_pct ?? -999) -
          (a.live_margin_of_safety_pct ?? -999)
      );
    } else if (sortBy === "irr") {
      arr.sort(
        (a, b) => (b.implied_irr_pct ?? -999) - (a.implied_irr_pct ?? -999)
      );
    } else {
      arr.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
    }
    return arr;
  }, [models, sortBy]);

  async function handleDelete(id: string) {
    setModels((prev) => prev.filter((m) => m.id !== id));
    await fetch(`/api/models?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  function handleLaunchTicker(e: React.FormEvent) {
    e.preventDefault();
    const clean = newTicker.trim().toUpperCase();
    if (!clean) return;
    router.push(`/stocks/${encodeURIComponent(clean)}?tab=valuation`);
  }

  const modeBadge = (mode: string) => {
    if (mode === "badolato") return "Badolato FCFF";
    if (mode === "dcf") return "2단계 DCF";
    return "간편 3단계";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Calculator className="w-5 h-5 text-emerald-500" />
            밸류에이션 모델 허브
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            종목별로 작성한 DCF · Badolato FCFF · 간편 3단계 모델을 한 화면에서 현재 주가 대비 안전마진 순으로 비교합니다.
          </p>
        </div>

        <form onSubmit={handleLaunchTicker} className="flex items-center gap-2">
          <input
            type="text"
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value)}
            placeholder="티커 입력 (예: AAPL)"
            className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 px-3 py-2 text-xs uppercase"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-3 py-2 text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            새 모델 작성
          </button>
        </form>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs">
          {[
            ["mos", "안전마진 높은 순"],
            ["irr", "기대 IRR 높은 순"],
            ["updated", "최근 수정 순"],
          ].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setSortBy(k as "mos" | "irr" | "updated")}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                sortBy === k
                  ? "bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        <button
          onClick={() => void fetchModels()}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          새로고침
        </button>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            저장된 밸류에이션 모델을 불러오는 중...
          </div>
        ) : sorted.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              아직 저장된 밸류에이션 모델이 없습니다.
            </div>
            <p className="text-xs text-slate-400">
              우측 상단에서 티커를 입력하거나, 관심종목 상세 페이지의 <strong>밸류에이션 · DCF</strong> 탭에서 첫 모델을 저장해 보세요.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {["AAPL", "TJX", "MSFT", "TSLA"].map((sym) => (
                <Link
                  key={sym}
                  href={`/stocks/${sym}?tab=valuation`}
                  className="px-3 py-1.5 rounded-lg text-xs border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold hover:bg-emerald-500/20"
                >
                  {sym} 모델 만들기 →
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="py-3 px-4 text-left">종목 · 모델</th>
                  <th className="py-3 px-3 text-left">방식</th>
                  {!businessOwnerMode && (
                    <th className="py-3 px-3 text-right">현재가</th>
                  )}
                  <th className="py-3 px-3 text-right">Bear / Base / Bull</th>
                  {!businessOwnerMode && (
                    <th className="py-3 px-3 text-right">안전마진</th>
                  )}
                  {!businessOwnerMode && (
                    <th className="py-3 px-3 text-right">예상 IRR</th>
                  )}
                  {!businessOwnerMode && (
                    <th className="py-3 px-3 text-right">Reverse DCF</th>
                  )}
                  <th className="py-3 px-3 text-right">수정일</th>
                  <th className="py-3 px-3 text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {sorted.map((m) => {
                  const mos = m.live_margin_of_safety_pct;
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <Link
                          href={`/stocks/${encodeURIComponent(m.ticker)}?tab=valuation`}
                          className="font-bold text-slate-900 dark:text-white hover:text-emerald-500 inline-flex items-center gap-1"
                        >
                          {m.ticker}
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {m.title}
                        </div>
                        {m.notes && (
                          <div className="text-[10px] text-slate-400 truncate max-w-[220px]">
                            {m.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {modeBadge(m.model_mode)}
                        </span>
                      </td>
                      {!businessOwnerMode && (
                        <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 dark:text-white">
                          {fmtUsd(m.current_price)}
                        </td>
                      )}
                      <td className="py-3 px-3 text-right font-mono">
                        <span className="text-rose-500">{fmtUsd(m.fair_value_bear)}</span>
                        <span className="mx-1 text-slate-400">/</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          {fmtUsd(m.fair_value_base)}
                        </span>
                        <span className="mx-1 text-slate-400">/</span>
                        <span className="text-blue-500">{fmtUsd(m.fair_value_bull)}</span>
                      </td>
                      {!businessOwnerMode && (
                        <td className="py-3 px-3 text-right font-mono font-bold">
                          {mos != null ? (
                            <span
                              className={`px-2 py-0.5 rounded-full ${
                                mos >= 20
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : mos >= 0
                                  ? "bg-teal-500/10 text-teal-600 dark:text-teal-400"
                                  : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {mos >= 0 ? "+" : ""}
                              {mos.toFixed(1)}%
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                      )}
                      {!businessOwnerMode && (
                        <td className="py-3 px-3 text-right font-mono">
                          {m.implied_irr_pct != null
                            ? `${m.implied_irr_pct >= 0 ? "+" : ""}${m.implied_irr_pct.toFixed(1)}%`
                            : "-"}
                        </td>
                      )}
                      {!businessOwnerMode && (
                        <td className="py-3 px-3 text-right font-mono text-slate-500">
                          {m.reverse_dcf_growth_pct != null
                            ? `연 ${m.reverse_dcf_growth_pct}%`
                            : "-"}
                        </td>
                      )}
                      <td className="py-3 px-3 text-right text-slate-400">
                        {m.updated_at?.slice(0, 10)}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => void handleDelete(m.id)}
                          title="삭제"
                          className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
