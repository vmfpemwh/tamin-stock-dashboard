"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRightLeft,
  Check,
  History,
  Link2,
  RefreshCw,
  Save,
  Sliders,
  Upload,
  Wallet,
} from "lucide-react";
import {
  AccountRecord,
  AccountTransactionRecord,
  HoldingRecord,
  UserSettings,
} from "@/lib/types";
import { formatCurrency, formatRelativeDate } from "@/lib/format";

function parseBrokerCsv(text: string): Array<{
  ticker: string;
  name: string;
  shares: number;
  avg_cost: number | null;
  market_price: number | null;
  market_value: number;
  asset_class: "equity" | "etf" | "fund" | "cash";
}> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerIdx = lines.findIndex((l) =>
    /(symbol|ticker|investment)/i.test(l)
  );
  if (headerIdx < 0) return [];

  const splitCsvLine = (line: string) =>
    line
      .split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/)
      .map((c) => c.replace(/^"|"$/g, "").trim());

  const headers = splitCsvLine(lines[headerIdx]).map((h) => h.toLowerCase());
  const idxTicker = headers.findIndex((h) => /(symbol|ticker)/.test(h));
  const idxName = headers.findIndex((h) =>
    /(description|name|investment)/.test(h)
  );
  const idxShares = headers.findIndex((h) => /(quantity|shares|units)/.test(h));
  const idxPrice = headers.findIndex((h) =>
    /(last price|price|share price)/.test(h)
  );
  const idxValue = headers.findIndex((h) =>
    /(current value|market value|total value|value)/.test(h)
  );
  const idxCost = headers.findIndex((h) =>
    /(average cost|cost basis per share|avg cost)/.test(h)
  );

  const parseNum = (s?: string) => {
    if (!s) return null;
    const cleaned = s.replace(/[$,%+\s,]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const results = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const rawTicker = idxTicker >= 0 ? cols[idxTicker] : "";
    if (!rawTicker || /^(cash|pending|total|account)/i.test(rawTicker)) continue;
    const ticker = rawTicker.replace(/\*\*$/g, "").trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,10}$/.test(ticker)) continue;

    const shares = parseNum(idxShares >= 0 ? cols[idxShares] : "") ?? 0;
    const price = parseNum(idxPrice >= 0 ? cols[idxPrice] : "");
    let value = parseNum(idxValue >= 0 ? cols[idxValue] : "");
    if (value == null && price != null && shares > 0) value = shares * price;
    if (value == null || value <= 0) continue;

    results.push({
      ticker,
      name: (idxName >= 0 ? cols[idxName] : "") || ticker,
      shares,
      avg_cost: parseNum(idxCost >= 0 ? cols[idxCost] : ""),
      market_price: price,
      market_value: Number(value.toFixed(2)),
      asset_class: "equity" as const,
    });
  }
  return results;
}

function parseFidelityHistoryCsv(text: string): Array<{
  external_tx_id: string;
  ticker: string;
  tx_type: "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER";
  trade_date: string;
  units: number;
  price: number | null;
  amount: number | null;
  fee: number;
  description: string;
}> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headerIdx = lines.findIndex(
    (l) => /run date/i.test(l) && /(action|symbol)/i.test(l)
  );
  if (headerIdx < 0) return [];

  const splitCsvLine = (line: string) =>
    line
      .split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/)
      .map((c) => c.replace(/^"|"$/g, "").trim());

  const headers = splitCsvLine(lines[headerIdx]).map((h) => h.toLowerCase());
  const idxDate = headers.findIndex((h) => /run date|trade date|date/.test(h));
  const idxAction = headers.findIndex((h) => /action/.test(h));
  const idxSymbol = headers.findIndex((h) => /symbol/.test(h));
  const idxQty = headers.findIndex((h) => /quantity/.test(h));
  const idxPrice = headers.findIndex((h) => /price/.test(h));
  const idxAmount = headers.findIndex((h) => /amount/.test(h));
  const idxFee = headers.findIndex((h) => /commission|fees/.test(h));

  const parseNum = (s?: string) => {
    if (!s) return null;
    const cleaned = s.replace(/[$,%+\s,]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const toIsoDate = (raw: string): string | null => {
    const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) {
      return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    return null;
  };

  const rows = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const tradeDate = toIsoDate(idxDate >= 0 ? cols[idxDate] || "" : "");
    const action = idxAction >= 0 ? cols[idxAction] || "" : "";
    const sym = (idxSymbol >= 0 ? cols[idxSymbol] || "" : "")
      .replace(/\*\*$/g, "")
      .trim()
      .toUpperCase();
    if (!tradeDate || !sym || /^(SPAXX|FDRXX|FCASH)$/i.test(sym)) continue;

    let txType: "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER" = "OTHER";
    if (/bought|reinvestment/i.test(action)) txType = "BUY";
    else if (/sold/i.test(action)) txType = "SELL";
    else if (/dividend/i.test(action)) txType = "DIVIDEND";
    else if (/split/i.test(action)) txType = "SPLIT";
    if (txType === "OTHER") continue;

    const units = Math.abs(parseNum(idxQty >= 0 ? cols[idxQty] : "") ?? 0);
    const price = parseNum(idxPrice >= 0 ? cols[idxPrice] : "");
    const amount = parseNum(idxAmount >= 0 ? cols[idxAmount] : "");
    const fee = Math.abs(parseNum(idxFee >= 0 ? cols[idxFee] : "") ?? 0);

    rows.push({
      external_tx_id: `csv-${tradeDate}-${txType}-${sym}-${units}-${amount ?? 0}-${i}`,
      ticker: sym,
      tx_type: txType,
      trade_date: tradeDate,
      units,
      price,
      amount,
      fee,
      description: action.slice(0, 280),
    });
  }
  return rows;
}

export function AccountsPanel({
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
  const router = useRouter();
  const [holdings, setHoldings] = useState<HoldingRecord[]>(initialHoldings);
  const [settings, setSettings] = useState<UserSettings>(initialSettings);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [syncingSnap, setSyncingSnap] = useState(false);
  const [accountFilter, setAccountFilter] = useState<string>("ALL");
  const [txTypeFilter, setTxTypeFilter] = useState<"trades" | "all">("trades");

  async function handleSnapTradeSync() {
    setSyncingSnap(true);
    setStatusMsg("");
    setErrorMsg("");
    try {
      const res = await fetch("/api/accounts/snaptrade/sync", {
        method: "POST",
      });
      const body = await res.json();
      if (!res.ok) {
        setErrorMsg(body.error || "SnapTrade 동기화에 실패했습니다.");
        return;
      }
      const s = body.summary;
      setStatusMsg(
        `Fidelity 동기화 완료: 계좌 ${s.accounts_synced}개, 보유종목 ${s.holdings_synced}개 (Cost Basis 포함), 거래내역 ${s.transactions_synced}건 반영됨.`
      );
      router.refresh();
      window.location.reload();
    } finally {
      setSyncingSnap(false);
    }
  }

  async function handleCsvUpload(accountId: string, file: File) {
    setErrorMsg("");
    const text = await file.text();
    const parsed = parseBrokerCsv(text);
    if (parsed.length === 0) {
      setErrorMsg(
        "CSV에서 보유 종목을 찾지 못했습니다. Symbol/Ticker, Quantity/Shares, Value 컬럼이 있는지 확인해 주세요."
      );
      return;
    }
    const res = await fetch(`/api/accounts/${accountId}/holdings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holdings: parsed }),
    });
    if (res.ok) {
      const data = await res.json();
      setHoldings(data.holdings);
      setStatusMsg(`${parsed.length}개 보유 종목을 반영했습니다.`);
      router.refresh();
    }
  }

  async function handleHistoryCsvUpload(accountId: string, file: File) {
    setErrorMsg("");
    const text = await file.text();
    const parsed = parseFidelityHistoryCsv(text);
    if (parsed.length === 0) {
      setErrorMsg(
        "거래내역 CSV에서 매수·매도·배당 기록을 찾지 못했습니다. Fidelity Accounts_History.csv 파일인지 확인해 주세요."
      );
      return;
    }
    const res = await fetch(`/api/accounts/${accountId}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactions: parsed }),
    });
    if (res.ok) {
      const data = await res.json();
      setStatusMsg(`과거 거래내역 ${data.count}건을 병합 저장했습니다.`);
      router.refresh();
      window.location.reload();
    } else {
      const body = await res.json();
      setErrorMsg(body.error || "거래내역 저장 실패");
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (res.ok) {
        setStatusMsg("투자 원칙 설정을 저장했습니다.");
      }
    } finally {
      setSavingSettings(false);
    }
  }

  const filteredHoldings = useMemo(() => {
    const base =
      accountFilter === "ALL"
        ? holdings
        : holdings.filter((h) => h.account_id === accountFilter);
    return [...base].sort((a, b) => b.market_value - a.market_value);
  }, [holdings, accountFilter]);

  const filteredTxs = useMemo(() => {
    return initialTransactions.filter((t) => {
      if (accountFilter !== "ALL" && t.account_id !== accountFilter) return false;
      if (txTypeFilter === "trades") {
        return t.tx_type === "BUY" || t.tx_type === "SELL";
      }
      return true;
    });
  }, [initialTransactions, accountFilter, txTypeFilter]);

  const totalMarketValue = filteredHoldings.reduce(
    (sum, h) => sum + h.market_value,
    0
  );
  const totalCostBasis = filteredHoldings.reduce(
    (sum, h) => sum + (h.avg_cost != null ? h.avg_cost * h.shares : 0),
    0
  );
  const totalUnrealized =
    totalCostBasis > 0 ? totalMarketValue - totalCostBasis : null;
  const totalReturnPct =
    totalCostBasis > 0 && totalUnrealized != null
      ? (totalUnrealized / totalCostBasis) * 100
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            계좌 연동 · 보유종목(Cost Basis) · 거래내역
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Fidelity는 SnapTrade OAuth로 보유종목·평단가·최근 2년 매수/매도 내역을
            자동 동기화하며, 2년 이전 내역이나 401(k)는 CSV 업로드로 보정할 수 있습니다.
          </p>
        </div>

        <button
          onClick={() => void handleSnapTradeSync()}
          disabled={syncingSnap || !snapTradeReady}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingSnap ? "animate-spin" : ""}`} />
          {syncingSnap
            ? "Fidelity 동기화 중..."
            : snapTradeReady
            ? "Fidelity 지금 동기화 (SnapTrade)"
            : "SnapTrade 키 미설정"}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Connected Brokerage Accounts */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {accounts.map((acc) => {
          const accHoldings = holdings.filter((h) => h.account_id === acc.id);
          const accTotal = accHoldings.reduce(
            (sum, h) => sum + h.market_value,
            0
          );
          const isLinked = acc.sync_mode === "snaptrade" && Boolean(acc.external_account_id);
          return (
            <div
              key={acc.id}
              className="rounded-xl border card-surface p-4 flex flex-col justify-between space-y-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-emerald-500 shrink-0" />
                    {acc.broker_name}
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      isLinked
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {isLinked ? "SnapTrade 연결됨" : "CSV / 스냅샷"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {acc.account_name}
                </p>

                <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800/80 space-y-1">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-slate-500">
                      종목 {accHoldings.length}개
                    </span>
                    <span className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(accTotal)}
                    </span>
                  </div>
                  {acc.cash_balance > 0 && (
                    <div className="flex items-baseline justify-between text-[11px] text-slate-500">
                      <span>현금 (Cash)</span>
                      <span className="tabular-nums">
                        {formatCurrency(acc.cash_balance)}
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-[10px] text-slate-400 mt-1.5">
                  마지막 반영:{" "}
                  {acc.last_synced_at
                    ? formatRelativeDate(acc.last_synced_at)
                    : "미반영"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-emerald-500/50 subtle-surface text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <Upload className="w-3 h-3" />
                  보유 CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleCsvUpload(acc.id, f);
                      e.target.value = "";
                    }}
                  />
                </label>

                <label
                  title="Fidelity Accounts_History.csv (2년 이전 과거 매수/매도일 보정)"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-emerald-500/50 subtle-surface text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <History className="w-3 h-3" />
                  거래 CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleHistoryCsvUpload(acc.id, f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter Bar for Holdings & Transactions */}
      {(holdings.length > 0 || initialTransactions.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setAccountFilter("ALL")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border ${
                accountFilter === "ALL"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                  : "border-slate-200 dark:border-slate-800 text-slate-500"
              }`}
            >
              전체 계좌
            </button>
            {accounts.map((a) => (
              <button
                key={a.id}
                onClick={() => setAccountFilter(a.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border ${
                  accountFilter === a.id
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    : "border-slate-200 dark:border-slate-800 text-slate-500"
                }`}
              >
                {a.broker_name} · {a.account_name}
              </button>
            ))}
          </div>
          {totalReturnPct != null && totalUnrealized != null && (
            <div className="text-xs tabular-nums flex items-center gap-3">
              <span className="text-slate-500">
                평가액:{" "}
                <strong className="text-slate-900 dark:text-white">
                  {formatCurrency(totalMarketValue)}
                </strong>
              </span>
              <span
                className={`font-semibold ${
                  totalUnrealized >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                평가손익 {totalUnrealized >= 0 ? "+" : ""}
                {formatCurrency(totalUnrealized)} (
                {totalReturnPct >= 0 ? "+" : ""}
                {totalReturnPct.toFixed(1)}%)
              </span>
            </div>
          )}
        </div>
      )}

      {/* Synced Holdings with Cost Basis */}
      {filteredHoldings.length > 0 && (
        <section className="rounded-xl border card-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                동기화된 보유 종목 &amp; 평단가 (Cost Basis)
              </h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {filteredHoldings.length}개 포지션
            </span>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 card-surface border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2 px-3 font-medium">티커</th>
                  <th className="py-2 px-2 font-medium">계좌</th>
                  <th className="py-2 px-2 font-medium text-right">수량</th>
                  <th className="py-2 px-2 font-medium text-right">평단가(Cost)</th>
                  <th className="py-2 px-2 font-medium text-right">현재가</th>
                  <th className="py-2 px-2 font-medium text-right">평가액</th>
                  <th className="py-2 px-2 font-medium text-right">평가손익</th>
                  <th className="py-2 px-3 font-medium text-right">수익률</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {filteredHoldings.map((h) => {
                  const costTotal =
                    h.avg_cost != null ? h.avg_cost * h.shares : null;
                  const pnl =
                    costTotal != null ? h.market_value - costTotal : null;
                  const retPct =
                    costTotal != null && costTotal > 0 && pnl != null
                      ? (pnl / costTotal) * 100
                      : null;
                  return (
                    <tr
                      key={h.id}
                      className="hover:bg-slate-100/60 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-2 px-3">
                        <Link
                          href={`/stocks/${h.ticker}`}
                          className="font-bold text-slate-900 dark:text-white hover:text-emerald-500"
                        >
                          {h.ticker}
                        </Link>
                        <div className="text-[10px] text-slate-500 truncate max-w-[160px]">
                          {h.name}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                        {h.account_name || h.broker_name}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {h.shares.toLocaleString(undefined, {
                          maximumFractionDigits: 3,
                        })}
                      </td>
                      <td
                        className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300"
                        title={
                          h.cost_basis_note
                            ? `${h.cost_basis_note}${
                                h.broker_avg_cost != null
                                  ? ` (Fidelity 표시 평단: $${h.broker_avg_cost.toFixed(2)})`
                                  : ""
                              }`
                            : undefined
                        }
                      >
                        {h.avg_cost != null ? `$${h.avg_cost.toFixed(2)}` : "-"}
                        {h.cost_basis_note && (
                          <span className="ml-1 px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9px] font-medium">
                            LTCG전
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-400">
                        {h.market_price != null
                          ? `$${h.market_price.toFixed(2)}`
                          : "-"}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums font-medium text-slate-900 dark:text-white">
                        {formatCurrency(h.market_value)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {pnl != null ? (
                          <span
                            className={
                              pnl >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }
                          >
                            {pnl >= 0 ? "+" : ""}
                            {formatCurrency(pnl)}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-semibold">
                        {retPct != null ? (
                          <span
                            className={
                              retPct >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }
                          >
                            {retPct >= 0 ? "+" : ""}
                            {retPct.toFixed(1)}%
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Synced Buy/Sell Transactions History */}
      {initialTransactions.length > 0 && (
        <section className="rounded-xl border card-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                매수 · 매도 거래내역 ({filteredTxs.length}건)
              </h2>
            </div>

            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 p-0.5 text-[11px]">
              <button
                onClick={() => setTxTypeFilter("trades")}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  txTypeFilter === "trades"
                    ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                    : "text-slate-500"
                }`}
              >
                매수·매도만
              </button>
              <button
                onClick={() => setTxTypeFilter("all")}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  txTypeFilter === "all"
                    ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900 font-medium"
                    : "text-slate-500"
                }`}
              >
                배당 포함 전체
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 card-surface border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2 px-3 font-medium">거래일</th>
                  <th className="py-2 px-2 font-medium">계좌</th>
                  <th className="py-2 px-2 font-medium">티커</th>
                  <th className="py-2 px-2 font-medium">구분</th>
                  <th className="py-2 px-2 font-medium text-right">수량</th>
                  <th className="py-2 px-2 font-medium text-right">체결단가</th>
                  <th className="py-2 px-3 font-medium text-right">금액</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {filteredTxs.slice(0, 120).map((tx) => (
                  <tr
                    key={tx.id}
                    className="hover:bg-slate-100/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-1.5 px-3 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {tx.trade_date}
                    </td>
                    <td className="py-1.5 px-2 text-slate-500 whitespace-nowrap">
                      {tx.account_name || tx.broker_name}
                    </td>
                    <td className="py-1.5 px-2 font-bold text-slate-900 dark:text-white">
                      <Link
                        href={`/stocks/${tx.ticker}`}
                        className="hover:text-emerald-500"
                      >
                        {tx.ticker}
                      </Link>
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          tx.tx_type === "BUY"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : tx.tx_type === "SELL"
                            ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                        }`}
                      >
                        {tx.tx_type}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                      {tx.units > 0
                        ? tx.units.toLocaleString(undefined, {
                            maximumFractionDigits: 4,
                          })
                        : "-"}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums text-slate-600 dark:text-slate-400">
                      {tx.price != null ? `$${tx.price.toFixed(2)}` : "-"}
                    </td>
                    <td className="py-1.5 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-white">
                      {tx.amount != null
                        ? formatCurrency(Math.abs(tx.amount))
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Position Sizing & Macro Rules */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-xl border card-surface p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              내 매수 비중 · 매크로 기준값
            </h2>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? "저장 중..." : "규칙 저장"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              label: "리서치 매수 상한 (%)",
              key: "research_max_weight_pct" as const,
            },
            {
              label: "확신 집중 기준 (%)",
              key: "conviction_target_weight_pct" as const,
            },
            {
              label: "단일 종목 최대 (%)",
              key: "max_single_weight_pct" as const,
            },
            {
              label: "VIX 경계 기준선",
              key: "vix_alert_threshold" as const,
            },
            {
              label: "CNN 공포 매수 기준",
              key: "fear_greed_buy_zone" as const,
            },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                {f.label}
              </label>
              <input
                type="number"
                step="0.5"
                value={settings[f.key]}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    [f.key]: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 subtle-surface px-3 py-2 text-xs text-slate-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}
