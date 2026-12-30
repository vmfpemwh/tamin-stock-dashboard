"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  Calculator,
  CheckCircle2,
  Compass,
  Gauge,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDashboardPreferences } from "./DashboardPreferencesProvider";

interface ValuationAnnualPoint {
  year: string;
  endDate: string;
  revenueM: number | null;
  operatingIncomeM: number | null;
  netIncomeM: number | null;
  ocfM: number | null;
  capexM: number | null;
  fcfM: number | null;
  daM: number | null;
  sharesM: number | null;
  opMarginPct: number | null;
  fcfMarginPct: number | null;
  netMarginPct: number | null;
  eps: number | null;
}

interface ValuationInputsPayload {
  ticker: string;
  companyName: string;
  source: string;
  currentPrice: number | null;
  sharesM: number | null;
  marketCapM: number | null;
  ttmRevenueM: number | null;
  ttmOperatingIncomeM: number | null;
  ttmNetIncomeM: number | null;
  ttmOcfM: number | null;
  ttmCapexM: number | null;
  ttmFcfM: number | null;
  ttmDaM: number | null;
  ttmTaxRatePct: number | null;
  ttmEps: number | null;
  cashM: number | null;
  totalDebtM: number | null;
  netCashM: number | null;
  revCagr3y: number | null;
  revCagr5y: number | null;
  revCagr10y: number | null;
  fcfCagr3y: number | null;
  fcfCagr5y: number | null;
  fcfCagr10y: number | null;
  epsCagr3y: number | null;
  epsCagr5y: number | null;
  avgOpMargin5y: number | null;
  avgFcfMargin5y: number | null;
  avgNetMargin5y: number | null;
  avgShareChange3yPct: number | null;
  currentPe: number | null;
  forwardPe: number | null;
  currentEvFcf: number | null;
  annualHistory: ValuationAnnualPoint[];
}

interface SavedModelRow {
  id: string;
  ticker: string;
  title: string;
  model_mode: "guided" | "dcf" | "badolato";
  saved_price: number | null;
  fair_value_bear: number | null;
  fair_value_base: number | null;
  fair_value_bull: number | null;
  implied_irr_pct: number | null;
  margin_of_safety_pct: number | null;
  reverse_dcf_growth_pct: number | null;
  discount_rate_pct: number | null;
  assumptions_json: Record<string, unknown>;
  notes: string;
  updated_at: string;
}

type ModelMode = "guided" | "dcf" | "badolato";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function fmtUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  return `$${v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtM(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  if (Math.abs(v) >= 1000) return `$${(v / 1000).toFixed(1)}B`;
  return `$${v.toFixed(0)}M`;
}

// Present value of 10-year 2-stage FCF + Gordon Growth Terminal Value
function computeTwoStageFairValue(params: {
  baseCashFlowM: number;
  growthRatePct: number;
  stage1Years: number;
  terminalGrowthPct: number;
  discountRatePct: number;
  netCashM: number;
  sharesM: number;
  includeNetCash: boolean;
}): { fairValue: number | null; pvStage1M: number; pvTerminalM: number } {
  const {
    baseCashFlowM,
    growthRatePct,
    stage1Years,
    terminalGrowthPct,
    discountRatePct,
    netCashM,
    sharesM,
    includeNetCash,
  } = params;
  if (baseCashFlowM <= 0 || sharesM <= 0) {
    return { fairValue: null, pvStage1M: 0, pvTerminalM: 0 };
  }
  const r = discountRatePct / 100;
  const g1 = growthRatePct / 100;
  const gT = Math.min(terminalGrowthPct / 100, r - 0.01);

  let cf = baseCashFlowM;
  let pvStage1M = 0;
  for (let yr = 1; yr <= stage1Years; yr++) {
    cf = cf * (1 + g1);
    pvStage1M += cf / Math.pow(1 + r, yr);
  }
  // Stage 2 smooth fade for years 6..10 if stage1Years == 5
  const totalYears = stage1Years === 5 ? 10 : stage1Years;
  if (stage1Years === 5) {
    for (let yr = 6; yr <= 10; yr++) {
      const fadeG = g1 + ((gT - g1) * (yr - 5)) / 5;
      cf = cf * (1 + fadeG);
      pvStage1M += cf / Math.pow(1 + r, yr);
    }
  }
  const terminalVal = (cf * (1 + gT)) / Math.max(0.01, r - gT);
  const pvTerminalM = terminalVal / Math.pow(1 + r, totalYears);
  const equityValM = pvStage1M + pvTerminalM + (includeNetCash ? netCashM : 0);
  const fairValue = equityValM / sharesM;
  return {
    fairValue: Number.isFinite(fairValue) && fairValue > 0 ? fairValue : null,
    pvStage1M,
    pvTerminalM,
  };
}

// Binary search Reverse DCF: what 10Y FCF CAGR justifies current market price?
function solveReverseDcfGrowthPct(params: {
  targetPrice: number;
  baseCashFlowM: number;
  discountRatePct: number;
  terminalGrowthPct: number;
  netCashM: number;
  sharesM: number;
  includeNetCash: boolean;
}): number | null {
  if (
    params.targetPrice <= 0 ||
    params.baseCashFlowM <= 0 ||
    params.sharesM <= 0
  ) {
    return null;
  }
  let lo = -25;
  let hi = 70;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const { fairValue } = computeTwoStageFairValue({
      baseCashFlowM: params.baseCashFlowM,
      growthRatePct: mid,
      stage1Years: 5,
      terminalGrowthPct: params.terminalGrowthPct,
      discountRatePct: params.discountRatePct,
      netCashM: params.netCashM,
      sharesM: params.sharesM,
      includeNetCash: params.includeNetCash,
    });
    if (fairValue == null || fairValue < params.targetPrice) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Number(((lo + hi) / 2).toFixed(1));
}

function MarginGauge({ mosPct }: { mosPct: number | null }) {
  const clamped = mosPct != null ? clamp(mosPct, -50, 60) : 0;
  // Map -50..60 to angle -90..+90 deg
  const ratio = (clamped + 50) / 110;
  const angleRad = Math.PI * (1 - ratio); // PI (left) to 0 (right)
  const cx = 100;
  const cy = 92;
  const r = 72;
  const nx = cx + r * 0.8 * Math.cos(angleRad);
  const ny = cy - r * 0.8 * Math.sin(angleRad);

  const label =
    mosPct == null
      ? "산출 불가"
      : mosPct >= 25
      ? "안전마진 충분"
      : mosPct >= 5
      ? "소폭 저평가"
      : mosPct >= -15
      ? "적정가 부근"
      : "고평가 구간";
  const colorClass =
    mosPct == null
      ? "text-slate-400"
      : mosPct >= 20
      ? "text-emerald-600 dark:text-emerald-400"
      : mosPct >= 0
      ? "text-teal-600 dark:text-teal-400"
      : mosPct >= -15
      ? "text-amber-600 dark:text-amber-400"
      : "text-rose-600 dark:text-rose-400";

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 112" className="w-48 h-28 overflow-visible">
        <path
          d="M 28 92 A 72 72 0 0 1 82 22"
          fill="none"
          stroke="#f43f5e"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.75"
        />
        <path
          d="M 86 21 A 72 72 0 0 1 132 28"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.8"
        />
        <path
          d="M 136 30 A 72 72 0 0 1 172 92"
          fill="none"
          stroke="#10b981"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.85"
        />
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-slate-800 dark:text-white"
        />
        <circle
          cx={cx}
          cy={cy}
          r="5"
          className="fill-slate-800 dark:fill-white"
        />
        <text
          x="22"
          y="108"
          fontSize="9"
          className="fill-slate-400"
          textAnchor="middle"
        >
          고평가
        </text>
        <text
          x="178"
          y="108"
          fontSize="9"
          className="fill-slate-400"
          textAnchor="middle"
        >
          안전마진
        </text>
      </svg>
      <div className={`text-lg font-bold -mt-2 ${colorClass}`}>
        {mosPct != null ? `${mosPct >= 0 ? "+" : ""}${mosPct.toFixed(1)}%` : "-"}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">
        {label}
      </div>
    </div>
  );
}

export function ValuationDcfTab({
  ticker,
  companyName,
  fallbackPrice,
}: {
  ticker: string;
  companyName: string;
  fallbackPrice?: number | null;
}) {
  const { businessOwnerMode } = useDashboardPreferences();
  const [inputs, setInputs] = useState<ValuationInputsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<ModelMode>("guided");
  const [savedModels, setSavedModels] = useState<SavedModelRow[]>([]);
  const [modelTitle, setModelTitle] = useState("기본 밸류에이션 모델");
  const [modelNotes, setModelNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  // Guided 3-Step parameters
  const [revGrowthPct, setRevGrowthPct] = useState(10);
  const [targetMarginPct, setTargetMarginPct] = useState(20);
  const [marginMetric, setMarginMetric] = useState<"fcf" | "net">("fcf");
  const [shareChangePct, setShareChangePct] = useState(-1.5);
  const [exitMultiple, setExitMultiple] = useState(22);
  const [discountRatePct, setDiscountRatePct] = useState(12);

  // 2-Stage DCF parameters
  const [dcfBaseMetric, setDcfBaseMetric] = useState<"fcf" | "netIncome" | "opIncome">("fcf");
  const [dcfGrowthPct, setDcfGrowthPct] = useState(10);
  const [terminalGrowthPct, setTerminalGrowthPct] = useState(3.0);
  const [includeNetCash, setIncludeNetCash] = useState(true);

  // Badolato FCFF parameters (NOPAT - Growth CapEx - dNWC - SBC)
  const [badolatoOpMarginPct, setBadolatoOpMarginPct] = useState(22);
  const [badolatoTaxPct, setBadolatoTaxPct] = useState(21);
  const [badolatoReinvestPctOfRevGrowth, setBadolatoReinvestPctOfRevGrowth] = useState(25);
  const [badolatoSbcPctOfRev, setBadolatoSbcPctOfRev] = useState(1.5);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [inRes, modRes] = await Promise.all([
        fetch(`/api/stocks/${encodeURIComponent(ticker)}/valuation-inputs`),
        fetch(`/api/models?ticker=${encodeURIComponent(ticker)}`),
      ]);
      if (!inRes.ok) {
        const j = await inRes.json().catch(() => ({}));
        throw new Error(j.error || "SEC 재무 데이터를 불러오지 못했습니다.");
      }
      const data = (await inRes.json()) as ValuationInputsPayload;
      setInputs(data);

      // Initialize sensible defaults anchored to company's real SEC history
      const anchorRev = clamp(
        data.revCagr5y ?? data.revCagr3y ?? 8,
        -5,
        25
      );
      setRevGrowthPct(Number(anchorRev.toFixed(1)));
      setDcfGrowthPct(Number(clamp(data.fcfCagr5y ?? anchorRev, 2, 22).toFixed(1)));

      const fcfMgn = data.avgFcfMargin5y ?? data.avgNetMargin5y ?? 15;
      setTargetMarginPct(Number(clamp(fcfMgn, 3, 55).toFixed(1)));
      setBadolatoOpMarginPct(Number(clamp(data.avgOpMargin5y ?? 20, 4, 60).toFixed(1)));
      setBadolatoTaxPct(Number(clamp(data.ttmTaxRatePct ?? 21, 5, 35).toFixed(1)));
      if (data.avgShareChange3yPct != null) {
        setShareChangePct(Number(clamp(data.avgShareChange3yPct, -8, 8).toFixed(1)));
      }
      const initMult =
        data.forwardPe && data.forwardPe > 5 && data.forwardPe < 50
          ? Math.round(data.forwardPe)
          : data.currentPe && data.currentPe > 5 && data.currentPe < 50
          ? Math.round(data.currentPe)
          : 20;
      setExitMultiple(clamp(initMult, 8, 40));

      if (modRes.ok) {
        const mj = await modRes.json();
        setSavedModels(mj.models ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  const currentPrice = inputs?.currentPrice ?? fallbackPrice ?? null;
  const sharesM = inputs?.sharesM ?? null;
  const netCashM = inputs?.netCashM ?? 0;

  // 1) Guided 3-Step 5Y Projection
  const guidedResult = useMemo(() => {
    const baseRev = inputs?.ttmRevenueM ?? null;
    if (!baseRev || baseRev <= 0 || !sharesM || sharesM <= 0) return null;

    const runScenario = (gRev: number, mgn: number, mult: number) => {
      let rev = baseRev;
      let sh = sharesM;
      const rows: Array<{
        yearLabel: string;
        revenueM: number;
        earningsM: number;
        perShare: number;
        impliedPrice: number;
      }> = [];
      const curYear = new Date().getFullYear();
      for (let yr = 1; yr <= 5; yr++) {
        rev = rev * (1 + gRev / 100);
        sh = Math.max(0.01, sh * (1 + shareChangePct / 100));
        const earningsM = rev * (mgn / 100);
        const perShare = earningsM / sh;
        const impliedPrice = perShare * mult;
        rows.push({
          yearLabel: `${curYear + yr}E`,
          revenueM: Number(rev.toFixed(1)),
          earningsM: Number(earningsM.toFixed(1)),
          perShare: Number(perShare.toFixed(2)),
          impliedPrice: Number(impliedPrice.toFixed(2)),
        });
      }
      const yr5Price = rows[4].impliedPrice + (includeNetCash ? netCashM / sh : 0);
      const presentFairValue = yr5Price / Math.pow(1 + discountRatePct / 100, 5);
      const irrPct =
        currentPrice && currentPrice > 0 && yr5Price > 0
          ? (Math.pow(yr5Price / currentPrice, 1 / 5) - 1) * 100
          : null;
      return {
        rows,
        yr5Price: Number(yr5Price.toFixed(2)),
        fairValue: Number(presentFairValue.toFixed(2)),
        irrPct: irrPct != null ? Number(irrPct.toFixed(1)) : null,
      };
    };

    const base = runScenario(revGrowthPct, targetMarginPct, exitMultiple);
    const bear = runScenario(
      Math.max(-5, revGrowthPct - 3),
      Math.max(2, targetMarginPct - 2.5),
      Math.max(6, exitMultiple - 3)
    );
    const bull = runScenario(
      revGrowthPct + 3,
      targetMarginPct + 2.5,
      exitMultiple + 3
    );

    const chartData = [
      ...(currentPrice
        ? [
            {
              label: "현재",
              base: currentPrice,
              bear: currentPrice,
              bull: currentPrice,
            },
          ]
        : []),
      ...base.rows.map((r, idx) => ({
        label: r.yearLabel,
        base: r.impliedPrice,
        bear: bear.rows[idx].impliedPrice,
        bull: bull.rows[idx].impliedPrice,
      })),
    ];

    return { base, bear, bull, chartData };
  }, [
    inputs?.ttmRevenueM,
    sharesM,
    revGrowthPct,
    targetMarginPct,
    shareChangePct,
    exitMultiple,
    discountRatePct,
    netCashM,
    includeNetCash,
    currentPrice,
  ]);

  // 2) 2-Stage DCF calculation
  const dcfResult = useMemo(() => {
    if (!inputs || !sharesM || sharesM <= 0) return null;
    const baseCfM =
      dcfBaseMetric === "fcf"
        ? inputs.ttmFcfM
        : dcfBaseMetric === "netIncome"
        ? inputs.ttmNetIncomeM
        : inputs.ttmOperatingIncomeM
        ? inputs.ttmOperatingIncomeM * (1 - (inputs.ttmTaxRatePct ?? 21) / 100)
        : null;
    if (!baseCfM || baseCfM <= 0) return null;

    const base = computeTwoStageFairValue({
      baseCashFlowM: baseCfM,
      growthRatePct: dcfGrowthPct,
      stage1Years: 5,
      terminalGrowthPct,
      discountRatePct,
      netCashM,
      sharesM,
      includeNetCash,
    });
    const bear = computeTwoStageFairValue({
      baseCashFlowM: baseCfM,
      growthRatePct: dcfGrowthPct - 3,
      stage1Years: 5,
      terminalGrowthPct: Math.max(1.5, terminalGrowthPct - 0.5),
      discountRatePct: discountRatePct + 1,
      netCashM,
      sharesM,
      includeNetCash,
    });
    const bull = computeTwoStageFairValue({
      baseCashFlowM: baseCfM,
      growthRatePct: dcfGrowthPct + 3,
      stage1Years: 5,
      terminalGrowthPct: Math.min(4.5, terminalGrowthPct + 0.5),
      discountRatePct: Math.max(7, discountRatePct - 1),
      netCashM,
      sharesM,
      includeNetCash,
    });

    // 5x5 Sensitivity Matrix (Discount Rate rows x Growth cols)
    const rSteps = [-2, -1, 0, 1, 2].map((d) => Math.max(6, discountRatePct + d));
    const gSteps = [-4, -2, 0, 2, 4].map((d) => dcfGrowthPct + d);
    const matrix = rSteps.map((rVal) =>
      gSteps.map((gVal) => {
        const res = computeTwoStageFairValue({
          baseCashFlowM: baseCfM,
          growthRatePct: gVal,
          stage1Years: 5,
          terminalGrowthPct,
          discountRatePct: rVal,
          netCashM,
          sharesM,
          includeNetCash,
        });
        return res.fairValue ? Number(res.fairValue.toFixed(1)) : null;
      })
    );

    return {
      baseCfM,
      fairValueBase: base.fairValue ? Number(base.fairValue.toFixed(2)) : null,
      fairValueBear: bear.fairValue ? Number(bear.fairValue.toFixed(2)) : null,
      fairValueBull: bull.fairValue ? Number(bull.fairValue.toFixed(2)) : null,
      pvStage1M: base.pvStage1M,
      pvTerminalM: base.pvTerminalM,
      rSteps,
      gSteps,
      matrix,
    };
  }, [
    inputs,
    sharesM,
    dcfBaseMetric,
    dcfGrowthPct,
    terminalGrowthPct,
    discountRatePct,
    netCashM,
    includeNetCash,
  ]);

  // 3) Badolato FCFF Model (NOPAT - Growth CapEx/NWC Reinvestment - SBC)
  const badolatoResult = useMemo(() => {
    const baseRev = inputs?.ttmRevenueM ?? null;
    if (!baseRev || baseRev <= 0 || !sharesM || sharesM <= 0) return null;

    const runBadolato = (gRev: number, opMgn: number, rPct: number) => {
      const r = rPct / 100;
      const gT = Math.min(terminalGrowthPct / 100, r - 0.01);
      let prevRev = baseRev;
      let pvSum = 0;
      const rows: Array<{
        yearLabel: string;
        revenueM: number;
        nopatM: number;
        reinvestmentM: number;
        sbcM: number;
        fcffM: number;
      }> = [];
      const curYear = new Date().getFullYear();

      let lastFcff = 0;
      for (let yr = 1; yr <= 10; yr++) {
        const g = yr <= 5 ? gRev / 100 : gRev / 100 + ((gT - gRev / 100) * (yr - 5)) / 5;
        const rev = prevRev * (1 + g);
        const revDelta = Math.max(0, rev - prevRev);
        const nopat = rev * (opMgn / 100) * (1 - badolatoTaxPct / 100);
        // Badolato principle: D&A = Maintenance CapEx (not added back). Subtract growth CapEx + dNWC & SBC.
        const reinvestment = revDelta * (badolatoReinvestPctOfRevGrowth / 100);
        const sbc = rev * (badolatoSbcPctOfRev / 100);
        const fcff = nopat - reinvestment - sbc;
        pvSum += fcff / Math.pow(1 + r, yr);
        lastFcff = fcff;
        if (yr <= 5) {
          rows.push({
            yearLabel: `${curYear + yr}E`,
            revenueM: Number(rev.toFixed(1)),
            nopatM: Number(nopat.toFixed(1)),
            reinvestmentM: Number(reinvestment.toFixed(1)),
            sbcM: Number(sbc.toFixed(1)),
            fcffM: Number(fcff.toFixed(1)),
          });
        }
        prevRev = rev;
      }

      const terminalVal = (Math.max(0, lastFcff) * (1 + gT)) / Math.max(0.01, r - gT);
      const pvTerminal = terminalVal / Math.pow(1 + r, 10);
      const equityM = pvSum + pvTerminal + (includeNetCash ? netCashM : 0);
      const fv = equityM / sharesM;
      return {
        rows,
        fairValue: Number.isFinite(fv) && fv > 0 ? Number(fv.toFixed(2)) : null,
      };
    };

    const base = runBadolato(revGrowthPct, badolatoOpMarginPct, discountRatePct);
    const bear = runBadolato(
      Math.max(0, revGrowthPct - 3),
      Math.max(3, badolatoOpMarginPct - 2.5),
      discountRatePct + 1
    );
    const bull = runBadolato(
      revGrowthPct + 3,
      badolatoOpMarginPct + 2.5,
      Math.max(7, discountRatePct - 1)
    );
    return { base, bear, bull };
  }, [
    inputs?.ttmRevenueM,
    sharesM,
    revGrowthPct,
    badolatoOpMarginPct,
    badolatoTaxPct,
    badolatoReinvestPctOfRevGrowth,
    badolatoSbcPctOfRev,
    terminalGrowthPct,
    discountRatePct,
    netCashM,
    includeNetCash,
  ]);

  // Active mode summary numbers
  const activeFairValues = useMemo(() => {
    if (mode === "guided" && guidedResult) {
      return {
        bear: guidedResult.bear.fairValue,
        base: guidedResult.base.fairValue,
        bull: guidedResult.bull.fairValue,
        irr: guidedResult.base.irrPct,
      };
    }
    if (mode === "dcf" && dcfResult) {
      const irr =
        currentPrice && currentPrice > 0 && dcfResult.fairValueBase
          ? Number(
              (
                discountRatePct +
                ((dcfResult.fairValueBase - currentPrice) / currentPrice) * 10
              ).toFixed(1)
            )
          : null;
      return {
        bear: dcfResult.fairValueBear,
        base: dcfResult.fairValueBase,
        bull: dcfResult.fairValueBull,
        irr,
      };
    }
    if (mode === "badolato" && badolatoResult) {
      const irr =
        currentPrice && currentPrice > 0 && badolatoResult.base.fairValue
          ? Number(
              (
                discountRatePct +
                ((badolatoResult.base.fairValue - currentPrice) / currentPrice) * 10
              ).toFixed(1)
            )
          : null;
      return {
        bear: badolatoResult.bear.fairValue,
        base: badolatoResult.base.fairValue,
        bull: badolatoResult.bull.fairValue,
        irr,
      };
    }
    return { bear: null, base: null, bull: null, irr: null };
  }, [mode, guidedResult, dcfResult, badolatoResult, currentPrice, discountRatePct]);

  const marginOfSafetyPct =
    currentPrice != null &&
    activeFairValues.base != null &&
    activeFairValues.base > 0
      ? Number(
          (((activeFairValues.base - currentPrice) / activeFairValues.base) * 100).toFixed(1)
        )
      : null;

  // Automatic Reverse DCF Reality Check (GuruFocus style)
  const reverseDcfGrowthPct = useMemo(() => {
    const cfBase =
      inputs?.ttmFcfM && inputs.ttmFcfM > 0
        ? inputs.ttmFcfM
        : inputs?.ttmNetIncomeM && inputs.ttmNetIncomeM > 0
        ? inputs.ttmNetIncomeM
        : null;
    if (!currentPrice || !cfBase || !sharesM) return null;
    return solveReverseDcfGrowthPct({
      targetPrice: currentPrice,
      baseCashFlowM: cfBase,
      discountRatePct,
      terminalGrowthPct,
      netCashM,
      sharesM,
      includeNetCash,
    });
  }, [
    currentPrice,
    inputs?.ttmFcfM,
    inputs?.ttmNetIncomeM,
    sharesM,
    discountRatePct,
    terminalGrowthPct,
    netCashM,
    includeNetCash,
  ]);

  const reverseCheckVerdict = useMemo(() => {
    if (reverseDcfGrowthPct == null) return null;
    const histRef = inputs?.fcfCagr5y ?? inputs?.revCagr5y ?? inputs?.revCagr3y;
    if (histRef == null) {
      return {
        tone: "neutral" as const,
        label: "과거 5년 비교치 부족",
        detail: `시장 내재 요구 성장률은 연 ${reverseDcfGrowthPct}%입니다.`,
      };
    }
    const diff = reverseDcfGrowthPct - histRef;
    if (diff <= -3) {
      return {
        tone: "good" as const,
        label: "보수적 기대치 (매력적)",
        detail: `시장이 요구하는 성장률(${reverseDcfGrowthPct}%)이 과거 5년 실적(${histRef}%)보다 ${Math.abs(diff).toFixed(1)}%p 낮습니다.`,
      };
    }
    if (diff <= 4) {
      return {
        tone: "warn" as const,
        label: "과거 실적 수준 반영",
        detail: `시장이 요구하는 성장률(${reverseDcfGrowthPct}%)이 과거 5년 실적(${histRef}%)과 유사합니다.`,
      };
    }
    return {
      tone: "hot" as const,
      label: "기대치 과열 주의",
      detail: `현재 주가는 과거 5년 실적(${histRef}%)보다 +${diff.toFixed(1)}%p 더 빠른 성장(${reverseDcfGrowthPct}%)을 선반영하고 있습니다.`,
    };
  }, [reverseDcfGrowthPct, inputs?.fcfCagr5y, inputs?.revCagr5y, inputs?.revCagr3y]);

  async function handleSaveModel() {
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker,
          company_name: companyName || inputs?.companyName || ticker,
          title: modelTitle.trim() || `${mode.toUpperCase()} 모델`,
          model_mode: mode,
          saved_price: currentPrice,
          fair_value_bear: activeFairValues.bear,
          fair_value_base: activeFairValues.base,
          fair_value_bull: activeFairValues.bull,
          implied_irr_pct: activeFairValues.irr,
          margin_of_safety_pct: marginOfSafetyPct,
          reverse_dcf_growth_pct: reverseDcfGrowthPct,
          discount_rate_pct: discountRatePct,
          assumptions_json: {
            revGrowthPct,
            targetMarginPct,
            marginMetric,
            shareChangePct,
            exitMultiple,
            discountRatePct,
            dcfBaseMetric,
            dcfGrowthPct,
            terminalGrowthPct,
            includeNetCash,
            badolatoOpMarginPct,
            badolatoTaxPct,
            badolatoReinvestPctOfRevGrowth,
            badolatoSbcPctOfRev,
          },
          notes: modelNotes,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || "모델 저장 실패");
      }
      const { model } = await res.json();
      setSavedModels((prev) => [model, ...prev]);
      setSaveMsg("모델 허브(/models)에 저장되었습니다.");
    } catch (e) {
      setSaveMsg(e instanceof Error ? e.message : "저장 중 오류");
    } finally {
      setSaving(false);
    }
  }

  function applySavedModel(m: SavedModelRow) {
    setMode(m.model_mode);
    setModelTitle(m.title);
    setModelNotes(m.notes || "");
    const a = (m.assumptions_json ?? {}) as Record<string, unknown>;
    if (typeof a.revGrowthPct === "number") setRevGrowthPct(a.revGrowthPct);
    if (typeof a.targetMarginPct === "number") setTargetMarginPct(a.targetMarginPct);
    if (typeof a.shareChangePct === "number") setShareChangePct(a.shareChangePct);
    if (typeof a.exitMultiple === "number") setExitMultiple(a.exitMultiple);
    if (typeof a.discountRatePct === "number") setDiscountRatePct(a.discountRatePct);
    if (typeof a.dcfGrowthPct === "number") setDcfGrowthPct(a.dcfGrowthPct);
    if (typeof a.terminalGrowthPct === "number") setTerminalGrowthPct(a.terminalGrowthPct);
    if (typeof a.badolatoOpMarginPct === "number") setBadolatoOpMarginPct(a.badolatoOpMarginPct);
    if (typeof a.badolatoTaxPct === "number") setBadolatoTaxPct(a.badolatoTaxPct);
    if (typeof a.badolatoReinvestPctOfRevGrowth === "number")
      setBadolatoReinvestPctOfRevGrowth(a.badolatoReinvestPctOfRevGrowth);
    if (typeof a.badolatoSbcPctOfRev === "number") setBadolatoSbcPctOfRev(a.badolatoSbcPctOfRev);
    setSaveMsg(`"${m.title}" 가정치를 불러왔습니다.`);
  }

  async function handleDeleteModel(id: string) {
    setSavedModels((prev) => prev.filter((x) => x.id !== id));
    await fetch(`/api/models?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-8 text-center text-sm text-slate-500">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-500" />
        SEC EDGAR 10년 재무 데이터를 바탕으로 밸류에이션 기초 값을 계산하는 중...
      </div>
    );
  }

  if (error || !inputs) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-sm text-rose-600 dark:text-rose-300">
        {error || "기초 데이터를 찾을 수 없습니다."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Mode Switcher & Quick Baseline Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              key: "guided" as const,
              label: "간편 3단계 (TIKR)",
              desc: "매출·마진·멀티플 5년 IRR",
            },
            {
              key: "dcf" as const,
              label: "2단계 DCF (GuruFocus)",
              desc: "FCF 10년 현금흐름 할인",
            },
            {
              key: "badolato" as const,
              label: "Badolato FCFF",
              desc: "NOPAT·성장CapEx·SBC 보수적",
            },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setMode(t.key)}
              className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer text-left ${
                mode === t.key
                  ? "bg-emerald-500 text-slate-950 font-semibold"
                  : "bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              <div>{t.label}</div>
              <div
                className={`text-[10px] ${
                  mode === t.key ? "text-slate-900/80" : "text-slate-400"
                }`}
              >
                {t.desc}
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <span className="text-slate-400 block text-[10px]">TTM 매출</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {fmtM(inputs.ttmRevenueM)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">TTM FCF</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {fmtM(inputs.ttmFcfM)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">순현금(현금-부채)</span>
            <span
              className={`font-semibold ${
                (inputs.netCashM ?? 0) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {fmtM(inputs.netCashM)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">희석 주식수</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {inputs.sharesM ? `${inputs.sharesM.toFixed(1)}M` : "-"}
            </span>
          </div>
          <Link
            href="/models"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            모델 허브
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Main 2-Column Workspace: Left Model Inputs & Chart | Right Margin Gauge + Automatic Reverse DCF */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {/* MODE 1: GUIDED 3-STEP (TIKR STYLE) */}
          {mode === "guided" && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Compass className="w-4 h-4 text-emerald-500" />
                  3단계 간편 밸류에이션 (향후 5년)
                </h3>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeNetCash}
                    onChange={(e) => setIncludeNetCash(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  순현금/순부채 반영
                </label>
              </div>

              {/* Step 1 */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Step 1. 향후 5년 연평균 매출 성장률 (CAGR)
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      value={revGrowthPct}
                      onChange={(e) => setRevGrowthPct(Number(e.target.value))}
                      className="w-20 text-right rounded-lg border border-blue-500/50 bg-blue-500/5 px-2 py-1 text-sm font-bold text-blue-700 dark:text-blue-300"
                    />
                    <span className="text-xs text-slate-500">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={-10}
                  max={35}
                  step={0.5}
                  value={clamp(revGrowthPct, -10, 35)}
                  onChange={(e) => setRevGrowthPct(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-400">과거 실적 앵커 (클릭 적용):</span>
                  {[
                    { label: "3년 CAGR", val: inputs.revCagr3y },
                    { label: "5년 CAGR", val: inputs.revCagr5y },
                    { label: "10년 CAGR", val: inputs.revCagr10y },
                  ].map(
                    (a) =>
                      a.val != null && (
                        <button
                          key={a.label}
                          onClick={() => setRevGrowthPct(a.val!)}
                          className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-emerald-500/50 cursor-pointer"
                        >
                          {a.label} {a.val}%
                        </button>
                      )
                  )}
                </div>
              </div>

              {/* Step 2 */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Step 2. 5년 뒤 목표 마진 & 주식수 변화
                    </span>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                      <button
                        onClick={() => {
                          setMarginMetric("fcf");
                          if (inputs.avgFcfMargin5y != null) {
                            setTargetMarginPct(inputs.avgFcfMargin5y);
                          }
                        }}
                        className={`px-2 py-0.5 cursor-pointer ${
                          marginMetric === "fcf"
                            ? "bg-emerald-500 text-slate-950 font-semibold"
                            : "text-slate-500"
                        }`}
                      >
                        FCF 마진
                      </button>
                      <button
                        onClick={() => {
                          setMarginMetric("net");
                          if (inputs.avgNetMargin5y != null) {
                            setTargetMarginPct(inputs.avgNetMargin5y);
                          }
                        }}
                        className={`px-2 py-0.5 cursor-pointer ${
                          marginMetric === "net"
                            ? "bg-emerald-500 text-slate-950 font-semibold"
                            : "text-slate-500"
                        }`}
                      >
                        순이익률
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      value={targetMarginPct}
                      onChange={(e) => setTargetMarginPct(Number(e.target.value))}
                      className="w-20 text-right rounded-lg border border-blue-500/50 bg-blue-500/5 px-2 py-1 text-sm font-bold text-blue-700 dark:text-blue-300"
                    />
                    <span className="text-xs text-slate-500">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={2}
                  max={60}
                  step={0.5}
                  value={clamp(targetMarginPct, 2, 60)}
                  onChange={(e) => setTargetMarginPct(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-400">5년 평균:</span>
                    {inputs.avgFcfMargin5y != null && (
                      <button
                        onClick={() => {
                          setMarginMetric("fcf");
                          setTargetMarginPct(inputs.avgFcfMargin5y!);
                        }}
                        className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 cursor-pointer"
                      >
                        FCF {inputs.avgFcfMargin5y}%
                      </button>
                    )}
                    {inputs.avgNetMargin5y != null && (
                      <button
                        onClick={() => {
                          setMarginMetric("net");
                          setTargetMarginPct(inputs.avgNetMargin5y!);
                        }}
                        className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 cursor-pointer"
                      >
                        순이익 {inputs.avgNetMargin5y}%
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">연 주식수 변화 (음수=자사주매입):</span>
                    <input
                      type="number"
                      step="0.5"
                      value={shareChangePct}
                      onChange={(e) => setShareChangePct(Number(e.target.value))}
                      className="w-16 text-right rounded-md border border-blue-500/40 bg-blue-500/5 px-1.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-300"
                    />
                    <span className="text-slate-400">%</span>
                  </div>
                </div>
              </div>

              {/* Step 3 */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Step 3-A. 5년 뒤 Exit 멀티플 ({marginMetric === "fcf" ? "P/FCF" : "P/E"})
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="1"
                          value={exitMultiple}
                          onChange={(e) => setExitMultiple(Number(e.target.value))}
                          className="w-16 text-right rounded-lg border border-blue-500/50 bg-blue-500/5 px-2 py-1 text-sm font-bold text-blue-700 dark:text-blue-300"
                        />
                        <span className="text-xs text-slate-500">x</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={45}
                      step={1}
                      value={clamp(exitMultiple, 6, 45)}
                      onChange={(e) => setExitMultiple(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                    {!businessOwnerMode && (
                      <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
                        {inputs.currentPe != null && (
                          <button
                            onClick={() => setExitMultiple(Math.round(inputs.currentPe!))}
                            className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 cursor-pointer"
                          >
                            현재 P/E {inputs.currentPe.toFixed(1)}x
                          </button>
                        )}
                        {inputs.forwardPe != null && (
                          <button
                            onClick={() => setExitMultiple(Math.round(inputs.forwardPe!))}
                            className="px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 cursor-pointer"
                          >
                            Fwd P/E {inputs.forwardPe.toFixed(1)}x
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Step 3-B. 요구수익률 (할인율)
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.5"
                          value={discountRatePct}
                          onChange={(e) => setDiscountRatePct(Number(e.target.value))}
                          className="w-16 text-right rounded-lg border border-blue-500/50 bg-blue-500/5 px-2 py-1 text-sm font-bold text-blue-700 dark:text-blue-300"
                        />
                        <span className="text-xs text-slate-500">%</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={7}
                      max={20}
                      step={0.5}
                      value={clamp(discountRatePct, 7, 20)}
                      onChange={(e) => setDiscountRatePct(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                    <div className="text-[11px] text-slate-400">
                      연 {discountRatePct}% 복리를 얻기 위한 현재 적정 매수가를 역산합니다.
                    </div>
                  </div>
                </div>
              </div>

              {/* 5-Year Projected Price Chart */}
              {guidedResult && (
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      5년 예상 주가 경로 (Bear / Base / Bull)
                    </span>
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      5년 뒤 Base 목표가: {fmtUsd(guidedResult.base.yr5Price)}
                    </span>
                  </div>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={guidedResult.chartData}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickFormatter={(v) => `$${v}`}
                          width={54}
                        />
                        <Tooltip
                          formatter={(val: unknown) => [
                            fmtUsd(Number(val)),
                            "",
                          ]}
                        />
                        {!businessOwnerMode && currentPrice != null && (
                          <ReferenceLine
                            y={currentPrice}
                            stroke="#64748b"
                            strokeDasharray="4 4"
                            label={{
                              value: `현재 ${fmtUsd(currentPrice)}`,
                              position: "insideTopLeft",
                              fontSize: 10,
                              fill: "#64748b",
                            }}
                          />
                        )}
                        <Area
                          type="monotone"
                          dataKey="bull"
                          name="Bull"
                          stroke="#10b981"
                          fill="#10b981"
                          fillOpacity={0.08}
                          strokeDasharray="4 3"
                        />
                        <Area
                          type="monotone"
                          dataKey="base"
                          name="Base"
                          stroke="#3b82f6"
                          fill="#3b82f6"
                          fillOpacity={0.16}
                          strokeWidth={2.5}
                        />
                        <Area
                          type="monotone"
                          dataKey="bear"
                          name="Bear"
                          stroke="#f43f5e"
                          fill="#f43f5e"
                          fillOpacity={0.05}
                          strokeDasharray="4 3"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>

                  {/* White Historical vs Blue Projection Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                          <th className="py-1.5 text-left font-medium">항목</th>
                          {inputs.annualHistory.slice(-2).map((h) => (
                            <th
                              key={h.year}
                              className="py-1.5 text-right font-medium px-2"
                            >
                              {h.year}A
                            </th>
                          ))}
                          {guidedResult.base.rows.map((p) => (
                            <th
                              key={p.yearLabel}
                              className="py-1.5 text-right font-semibold px-2 text-blue-600 dark:text-blue-400 bg-blue-500/5"
                            >
                              {p.yearLabel}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        <tr>
                          <td className="py-1.5 font-medium text-slate-700 dark:text-slate-300">
                            매출 ($M)
                          </td>
                          {inputs.annualHistory.slice(-2).map((h) => (
                            <td key={h.year} className="py-1.5 text-right px-2">
                              {h.revenueM != null ? h.revenueM.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "-"}
                            </td>
                          ))}
                          {guidedResult.base.rows.map((p) => (
                            <td
                              key={p.yearLabel}
                              className="py-1.5 text-right px-2 text-blue-700 dark:text-blue-300 bg-blue-500/5 font-medium"
                            >
                              {p.revenueM.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-1.5 font-medium text-slate-700 dark:text-slate-300">
                            {marginMetric === "fcf" ? "FCF ($M)" : "순이익 ($M)"}
                          </td>
                          {inputs.annualHistory.slice(-2).map((h) => {
                            const val = marginMetric === "fcf" ? h.fcfM : h.netIncomeM;
                            return (
                              <td key={h.year} className="py-1.5 text-right px-2">
                                {val != null ? val.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "-"}
                              </td>
                            );
                          })}
                          {guidedResult.base.rows.map((p) => (
                            <td
                              key={p.yearLabel}
                              className="py-1.5 text-right px-2 text-blue-700 dark:text-blue-300 bg-blue-500/5 font-medium"
                            >
                              {p.earningsM.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-1.5 font-medium text-slate-700 dark:text-slate-300">
                            예상 주가 ($)
                          </td>
                          {inputs.annualHistory.slice(-2).map((h) => (
                            <td key={h.year} className="py-1.5 text-right px-2 text-slate-400">
                              -
                            </td>
                          ))}
                          {guidedResult.base.rows.map((p) => (
                            <td
                              key={p.yearLabel}
                              className="py-1.5 text-right px-2 text-blue-700 dark:text-blue-300 bg-blue-500/5 font-semibold"
                            >
                              {fmtUsd(p.impliedPrice)}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: 2-STAGE DCF + 5x5 SENSITIVITY HEATMAP */}
          {mode === "dcf" && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-500" />
                  2단계 현금흐름 할인 (5년 고성장 + 5년 점진 둔화 + 영구가치)
                </h3>
                <div className="flex items-center gap-1 text-xs">
                  {(
                    [
                      ["fcf", "FCF 기준"],
                      ["netIncome", "순이익 기준"],
                      ["opIncome", "NOPAT 기준"],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      onClick={() => setDcfBaseMetric(k)}
                      className={`px-2 py-1 rounded-lg cursor-pointer ${
                        dcfBaseMetric === k
                          ? "bg-emerald-500 text-slate-950 font-semibold"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">1~5년 성장률</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">
                      {dcfGrowthPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={30}
                    step={0.5}
                    value={clamp(dcfGrowthPct, -5, 30)}
                    onChange={(e) => setDcfGrowthPct(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                  <div className="text-[10px] text-slate-400">
                    5Y FCF CAGR: {inputs.fcfCagr5y != null ? `${inputs.fcfCagr5y}%` : "-"}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">할인율 (WACC/허들)</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">
                      {discountRatePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={7}
                    max={18}
                    step={0.5}
                    value={clamp(discountRatePct, 7, 18)}
                    onChange={(e) => setDiscountRatePct(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                  <div className="text-[10px] text-slate-400">가치투자 기본 권장 10~12%</div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">영구 성장률</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">
                      {terminalGrowthPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4.5}
                    step={0.25}
                    value={clamp(terminalGrowthPct, 1, 4.5)}
                    onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                  <div className="text-[10px] text-slate-400">장기 GDP 성장률 2.5~3.0%</div>
                </div>
              </div>

              {dcfResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3">
                      <span className="text-slate-400 block text-[10px]">1~10년 현금흐름 현재가치</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {fmtM(dcfResult.pvStage1M)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3">
                      <span className="text-slate-400 block text-[10px]">영구가치 현재가치</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {fmtM(dcfResult.pvTerminalM)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3">
                      <span className="text-slate-400 block text-[10px]">순현금(현금-부채)</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {includeNetCash ? fmtM(netCashM) : "미반영"}
                      </span>
                    </div>
                  </div>

                  {/* 5x5 Sensitivity Heatmap */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      민감도 매트릭스 (할인율 × 1~5년 성장률 → 주당 적정가치)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-center border-collapse">
                        <thead>
                          <tr className="text-[11px] text-slate-400">
                            <th className="p-1.5 text-left">할인율 \ 성장률</th>
                            {dcfResult.gSteps.map((g) => (
                              <th key={g} className="p-1.5 font-semibold">
                                {g.toFixed(1)}%
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {dcfResult.rSteps.map((rVal, ri) => (
                            <tr key={rVal} className="border-t border-slate-100 dark:border-slate-800">
                              <td className="p-1.5 text-left font-semibold text-slate-500">
                                {rVal.toFixed(1)}%
                              </td>
                              {dcfResult.matrix[ri].map((cellVal, ci) => {
                                const isCenter = ri === 2 && ci === 2;
                                const isUndervalued =
                                  !businessOwnerMode &&
                                  currentPrice != null &&
                                  cellVal != null &&
                                  cellVal >= currentPrice * 1.15;
                                const isOvervalued =
                                  !businessOwnerMode &&
                                  currentPrice != null &&
                                  cellVal != null &&
                                  cellVal < currentPrice * 0.9;
                                return (
                                  <td
                                    key={`${ri}-${ci}`}
                                    className={`p-1.5 font-mono text-[11px] rounded ${
                                      isCenter
                                        ? "ring-2 ring-blue-500 font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300"
                                        : isUndervalued
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                        : isOvervalued
                                        ? "bg-rose-500/10 text-rose-600 dark:text-rose-300"
                                        : "text-slate-700 dark:text-slate-300"
                                    }`}
                                  >
                                    {cellVal != null ? `$${cellVal.toFixed(0)}` : "-"}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300">
                  현재 선택한 기준 현금흐름이 음수이거나 데이터가 없어 2단계 DCF를 계산할 수 없습니다. 간편 3단계 모드나 다른 기준 지표로 전환해 주세요.
                </div>
              )}
            </div>
          )}

          {/* MODE 3: BADOLATO FCFF (FRED'S CONSERVATIVE MODEL) */}
          {mode === "badolato" && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  Badolato FCFF 보수적 밸류에이션
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  감가상각(D&A)을 유지 CapEx로 간주해 더하지 않고, <strong>NOPAT - 성장 재투자(성장 CapEx+운전자본) - 주식보상비용(SBC)</strong>으로 보수적 주주 현금흐름을 추정합니다.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-500 block">매출 성장률 (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={revGrowthPct}
                    onChange={(e) => setRevGrowthPct(Number(e.target.value))}
                    className="w-full rounded-lg border border-blue-500/50 bg-blue-500/5 px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">목표 영업이익률 (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={badolatoOpMarginPct}
                    onChange={(e) => setBadolatoOpMarginPct(Number(e.target.value))}
                    className="w-full rounded-lg border border-blue-500/50 bg-blue-500/5 px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">성장 재투자율 (Δ매출 %)</span>
                  <input
                    type="number"
                    step="5"
                    value={badolatoReinvestPctOfRevGrowth}
                    onChange={(e) =>
                      setBadolatoReinvestPctOfRevGrowth(Number(e.target.value))
                    }
                    className="w-full rounded-lg border border-blue-500/50 bg-blue-500/5 px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-300"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">SBC 비용 (매출 대비 %)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={badolatoSbcPctOfRev}
                    onChange={(e) => setBadolatoSbcPctOfRev(Number(e.target.value))}
                    className="w-full rounded-lg border border-blue-500/50 bg-blue-500/5 px-2.5 py-1.5 font-semibold text-blue-700 dark:text-blue-300"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-500 block">실효세율 (%)</span>
                  <input
                    type="number"
                    step="1"
                    value={badolatoTaxPct}
                    onChange={(e) => setBadolatoTaxPct(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">할인율 (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={discountRatePct}
                    onChange={(e) => setDiscountRatePct(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">영구성장률 (%)</span>
                  <input
                    type="number"
                    step="0.25"
                    value={terminalGrowthPct}
                    onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                  />
                </label>
              </div>

              {badolatoResult && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                        <th className="py-1.5 text-left">연도</th>
                        <th className="py-1.5 text-right">매출 ($M)</th>
                        <th className="py-1.5 text-right">NOPAT</th>
                        <th className="py-1.5 text-right">성장 재투자</th>
                        <th className="py-1.5 text-right">SBC 차감</th>
                        <th className="py-1.5 text-right text-emerald-600 dark:text-emerald-400">
                          보수적 FCFF
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                      {badolatoResult.base.rows.map((r) => (
                        <tr key={r.yearLabel}>
                          <td className="py-1.5 font-semibold text-blue-600 dark:text-blue-400">
                            {r.yearLabel}
                          </td>
                          <td className="py-1.5 text-right">{r.revenueM.toLocaleString()}</td>
                          <td className="py-1.5 text-right">{r.nopatM.toLocaleString()}</td>
                          <td className="py-1.5 text-right text-rose-500">
                            -{r.reinvestmentM.toLocaleString()}
                          </td>
                          <td className="py-1.5 text-right text-rose-500">
                            -{r.sbcM.toLocaleString()}
                          </td>
                          <td className="py-1.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            {r.fcffM.toLocaleString()}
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

        {/* RIGHT COLUMN (5 cols): Fair Value Summary + Margin Gauge + Automatic Reverse DCF + Save */}
        <div className="lg:col-span-5 space-y-4">
          {/* Intrinsic Value & Margin of Safety Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-emerald-500" />
                산출 적정가치 & 안전마진
              </span>
              {!businessOwnerMode && (
                <span className="text-xs text-slate-500">
                  현재가 <strong className="text-slate-900 dark:text-white">{fmtUsd(currentPrice)}</strong>
                </span>
              )}
            </div>

            {businessOwnerMode ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <Briefcase className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>오너 모드</strong>에서는 현재 주가와 안전마진을 숨깁니다. 아래 적정가치 가정을 먼저 확정한 뒤 상단에서 오너 모드를 해제해 시장 가격과 비교해 보세요.
                </div>
              </div>
            ) : (
              <MarginGauge mosPct={marginOfSafetyPct} />
            )}

            {/* Bear / Base / Bull Cards */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5">
                <div className="text-[10px] font-semibold text-rose-500">Bear (보수)</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {fmtUsd(activeFairValues.bear)}
                </div>
              </div>
              <div className="rounded-xl border-2 border-emerald-500/50 bg-emerald-500/10 p-2.5">
                <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                  Base (기본)
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {fmtUsd(activeFairValues.base)}
                </div>
              </div>
              <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-2.5">
                <div className="text-[10px] font-semibold text-blue-500">Bull (낙관)</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                  {fmtUsd(activeFairValues.bull)}
                </div>
              </div>
            </div>

            {!businessOwnerMode && activeFairValues.irr != null && (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2.5 text-xs">
                <span className="text-slate-500">현재가 매수 시 예상 연복리 (IRR)</span>
                <span
                  className={`font-bold text-sm ${
                    activeFairValues.irr >= discountRatePct
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  연 {activeFairValues.irr >= 0 ? "+" : ""}
                  {activeFairValues.irr.toFixed(1)}%
                </span>
              </div>
            )}
          </div>

          {/* Automatic Reverse DCF Reality Check (GuruFocus Style) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                자동 Reverse DCF 현실성 검증
              </span>
              <span className="text-[10px] text-slate-400">할인율 {discountRatePct}% 기준</span>
            </div>

            {businessOwnerMode ? (
              <div className="text-xs text-slate-400 py-2">
                오너 모드 해제 시 현재 주가에 내재된 시장 성장 기대치를 자동으로 역산해 보여줍니다.
              </div>
            ) : reverseDcfGrowthPct != null ? (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  현재 주가(<strong>{fmtUsd(currentPrice)}</strong>)에서 연{" "}
                  <strong>{discountRatePct}%</strong> 복리 수익을 얻으려면, 이 회사는 향후 5년간 FCF를 매년{" "}
                  <strong className="text-base text-slate-900 dark:text-white underline decoration-amber-500">
                    {reverseDcfGrowthPct}%
                  </strong>{" "}
                  성장시켜야 합니다.
                </p>

                {reverseCheckVerdict && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      reverseCheckVerdict.tone === "good"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : reverseCheckVerdict.tone === "hot"
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {reverseCheckVerdict.label}
                    </div>
                    <p className="text-[11px] mt-0.5 opacity-90">
                      {reverseCheckVerdict.detail}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px]">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                    <div className="text-slate-400">과거 3Y 매출</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {inputs.revCagr3y != null ? `${inputs.revCagr3y}%` : "-"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                    <div className="text-slate-400">과거 5Y 매출</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {inputs.revCagr5y != null ? `${inputs.revCagr5y}%` : "-"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-2">
                    <div className="text-slate-400">과거 5Y FCF</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {inputs.fcfCagr5y != null ? `${inputs.fcfCagr5y}%` : "-"}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400">
                TTM FCF 또는 순이익이 음수이거나 현재가 정보가 없어 Reverse DCF를 역산할 수 없습니다.
              </div>
            )}
          </div>

          {/* Save to Valuation Model Hub */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111622] p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              모델 허브에 저장
            </div>
            <input
              type="text"
              value={modelTitle}
              onChange={(e) => setModelTitle(e.target.value)}
              placeholder="모델 이름 (예: 2026 Q4 보수적 DCF)"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <textarea
              rows={2}
              value={modelNotes}
              onChange={(e) => setModelNotes(e.target.value)}
              placeholder="핵심 가정 메모 (예: 자사주 연 2% 매입, 클라우드 마진 확대 가정)"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <button
              onClick={() => void handleSaveModel()}
              disabled={saving || activeFairValues.base == null}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-xs cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? "저장 중..." : "현재 모델 저장하기"}
            </button>
            {saveMsg && (
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {saveMsg}
              </div>
            )}

            {savedModels.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-400">
                  이 종목에 저장된 모델 ({savedModels.length})
                </div>
                {savedModels.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-xs"
                  >
                    <button
                      onClick={() => applySavedModel(m)}
                      className="text-left hover:text-emerald-500 cursor-pointer min-w-0 flex-1"
                    >
                      <div className="font-medium truncate text-slate-900 dark:text-white">
                        {m.title}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Base {fmtUsd(m.fair_value_base)} · {m.model_mode} ·{" "}
                        {m.updated_at?.slice(0, 10)}
                      </div>
                    </button>
                    <button
                      onClick={() => void handleDeleteModel(m.id)}
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
