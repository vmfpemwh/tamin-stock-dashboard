"use client";

import { useState } from "react";
import { Bell, X } from "lucide-react";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

export function QuickAlertModal({
  ticker,
  companyName,
  currentPrice,
  onClose,
  onCreated,
}: {
  ticker: string;
  companyName?: string;
  currentPrice?: number | null;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const { refreshAlertLogs } = useDashboardPreferences();
  const [metricType, setMetricType] = useState<
    "price" | "fwd_pe" | "fcf_yield" | "low_52w_pct" | "sec_filing" | "insider_buy"
  >("price");
  const [operator, setOperator] = useState<"<=" | ">=">("<=");
  const [threshold, setThreshold] = useState<string>(
    currentPrice != null ? String(Number((currentPrice * 0.9).toFixed(2))) : ""
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const isEvent = metricType === "sec_filing" || metricType === "insider_buy";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker,
          company_name: companyName || ticker,
          metric_type: metricType,
          operator: isEvent ? "event" : operator,
          threshold_value: isEvent ? null : Number(threshold),
          note,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "알림 저장 실패");
      }
      await refreshAlertLogs();
      onCreated?.();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-500" />
            {ticker} 알림 등록
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">알림 조건 유형</span>
            <select
              value={metricType}
              onChange={(e) => {
                const v = e.target.value as typeof metricType;
                setMetricType(v);
                if (v === "fcf_yield") {
                  setOperator(">=");
                  setThreshold("5");
                } else if (v === "fwd_pe") {
                  setOperator("<=");
                  setThreshold("18");
                } else if (v === "low_52w_pct") {
                  setOperator("<=");
                  setThreshold("5");
                } else if (v === "price") {
                  setOperator("<=");
                  setThreshold(
                    currentPrice != null
                      ? String(Number((currentPrice * 0.9).toFixed(2)))
                      : ""
                  );
                }
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <option value="price">목표 주가 도달 ($)</option>
              <option value="fwd_pe">Forward P/E 도달 (배)</option>
              <option value="fcf_yield">FCF Yield 도달 (%)</option>
              <option value="low_52w_pct">52주 신저가 근접 (% 이내)</option>
              <option value="sec_filing">신규 SEC 공시 (10-K/10-Q/8-K)</option>
              <option value="insider_buy">내부자 거래 (Form 4) 발생</option>
            </select>
          </label>

          {!isEvent && (
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-slate-500 font-medium">비교</span>
                <select
                  value={operator}
                  onChange={(e) => setOperator(e.target.value as "<=" | ">=")}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2"
                >
                  <option value="<=">이하 (≤)</option>
                  <option value=">=">이상 (≥)</option>
                </select>
              </label>
              <label className="col-span-2 space-y-1">
                <span className="text-slate-500 font-medium">
                  기준 값{" "}
                  {metricType === "price"
                    ? "(USD)"
                    : metricType === "fwd_pe"
                    ? "(배)"
                    : "(%)"}
                </span>
                <input
                  type="number"
                  step="any"
                  required
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 font-semibold"
                />
              </label>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-slate-500 font-medium">메모 (선택)</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="예: 안전마진 25% 구간 1차 분할매수"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2"
            />
          </label>
        </div>

        {err && <div className="text-xs text-rose-500">{err}</div>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer disabled:opacity-50"
          >
            {busy ? "저장 중..." : "알림 등록"}
          </button>
        </div>
      </form>
    </div>
  );
}
