"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calculator,
  Flame,
  Target,
} from "lucide-react";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface TopModel {
  id: string;
  ticker: string;
  title: string;
  current_price: number | null;
  fair_value_base: number | null;
  live_margin_of_safety_pct: number | null;
  implied_irr_pct: number | null;
}

interface WatchTarget {
  ticker: string;
  company_name: string;
  current_price: number | null;
  target_buy_price: number | null;
  pct_to_buy: number | null;
  in_buy_zone: boolean;
}

interface ConsensusRow {
  ticker: string;
  issuer_name: string;
  holders: Array<{ slug: string; name: string; weight: number; action: string }>;
  buyAddCount: number;
}

export function HomeSummaryWidgets() {
  const { businessOwnerMode } = useDashboardPreferences();
  const [models, setModels] = useState<TopModel[]>([]);
  const [targets, setTargets] = useState<WatchTarget[]>([]);
  const [consensus, setConsensus] = useState<ConsensusRow[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/models").then((r) => (r.ok ? r.json() : { models: [] })),
      fetch("/api/watchlists").then((r) => (r.ok ? r.json() : { watchlists: [] })),
      fetch("/api/gurus").then((r) => (r.ok ? r.json() : { consensus: [] })),
    ])
      .then(([mJson, wJson, gJson]) => {
        if (!active) return;
        const mList = ((mJson.models ?? []) as TopModel[])
          .sort(
            (a, b) =>
              (b.live_margin_of_safety_pct ?? -999) -
              (a.live_margin_of_safety_pct ?? -999)
          )
          .slice(0, 5);
        setModels(mList);

        const allWlItems: WatchTarget[] = [];
        for (const wl of wJson.watchlists ?? []) {
          for (const it of wl.items ?? []) {
            if (it.target_buy_price != null) allWlItems.push(it);
          }
        }
        allWlItems.sort(
          (a, b) =>
            Math.abs(a.pct_to_buy ?? 999) - Math.abs(b.pct_to_buy ?? 999)
        );
        setTargets(allWlItems.slice(0, 5));

        setConsensus(((gJson.consensus ?? []) as ConsensusRow[]).slice(0, 5));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Widget 1: Top Valuation Models by Margin of Safety */}
      <div className="rounded-xl border card-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Calculator className="w-3.5 h-3.5 text-emerald-500" />
            내 밸류에이션 모델 Top 5
          </h3>
          <Link
            href="/models"
            className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
          >
            허브 <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
        {models.length === 0 ? (
          <p className="text-[11px] text-slate-400 py-4 text-center">
            저장된 DCF 모델이 아직 없습니다. 종목 페이지의 밸류에이션 탭에서 저장해 보세요.
          </p>
        ) : (
          <div className="space-y-1.5">
            {models.map((m) => (
              <Link
                key={m.id}
                href={`/stocks/${encodeURIComponent(m.ticker)}?tab=valuation`}
                className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/80 px-2.5 py-2 text-xs hover:border-emerald-500/40"
              >
                <div className="min-w-0">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {m.ticker}
                  </span>
                  <span className="text-[10px] text-slate-400 ml-1.5 truncate">
                    Base ${m.fair_value_base?.toFixed(0) ?? "-"}
                  </span>
                </div>
                {!businessOwnerMode && m.live_margin_of_safety_pct != null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      m.live_margin_of_safety_pct >= 15
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                    }`}
                  >
                    안전마진 {m.live_margin_of_safety_pct >= 0 ? "+" : ""}
                    {m.live_margin_of_safety_pct}%
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Widget 2: Watchlist Price Targets */}
      <div className="rounded-xl border card-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-blue-500" />
            워치리스트 목표 매수가 근접
          </h3>
          <Link
            href="/portfolios?tab=watchlists"
            className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
          >
            전체 <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
        {targets.length === 0 ? (
          <p className="text-[11px] text-slate-400 py-4 text-center">
            워치리스트에 목표 매수가를 설정하면 근접 종목이 자동 정렬됩니다.
          </p>
        ) : (
          <div className="space-y-1.5">
            {targets.map((t) => (
              <Link
                key={t.ticker}
                href={`/stocks/${encodeURIComponent(t.ticker)}`}
                className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/80 px-2.5 py-2 text-xs hover:border-emerald-500/40"
              >
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {t.ticker}
                  </span>
                  {!businessOwnerMode && (
                    <span className="text-[10px] text-slate-400 ml-1.5">
                      목표 ${t.target_buy_price}
                    </span>
                  )}
                </div>
                {!businessOwnerMode && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      t.in_buy_zone
                        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                    }`}
                  >
                    {t.in_buy_zone
                      ? "매수권 진입!"
                      : t.pct_to_buy != null
                      ? `${t.pct_to_buy.toFixed(1)}%`
                      : "-"}
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Widget 3: Superinvestor 13F Consensus */}
      <div className="rounded-xl border card-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            슈퍼투자자 13F 컨센서스
          </h3>
          <Link
            href="/gurus"
            className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5"
          >
            구루 13F <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
        {consensus.length === 0 ? (
          <p className="text-[11px] text-slate-400 py-4 text-center">
            구루 13F 동기화 후 2명 이상 동시 보유·매수 종목이 표시됩니다.
          </p>
        ) : (
          <div className="space-y-1.5">
            {consensus.map((c) => (
              <Link
                key={c.ticker}
                href={`/stocks/${encodeURIComponent(c.ticker)}`}
                className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/80 px-2.5 py-2 text-xs hover:border-emerald-500/40"
              >
                <div className="min-w-0">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {c.ticker}
                  </span>
                  <span className="text-[10px] text-slate-400 ml-1.5 truncate">
                    {c.holders.length}명 보유
                  </span>
                </div>
                {c.buyAddCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {c.buyAddCount}명 매수
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-400">보유 유지</span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
