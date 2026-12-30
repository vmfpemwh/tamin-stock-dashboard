import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

interface UniverseRow {
  ticker: string;
  name: string;
  sector: string | null;
  industry: string | null;
  price: number | null;
  market_cap_m: number | null;
  pe_ttm: number | null;
  forward_pe: number | null;
  ev_ebitda: number | null;
  p_fcf: number | null;
  fcf_yield: number | null;
  roic: number | null;
  roic_5y_avg: number | null;
  operating_margin: number | null;
  operating_margin_5y_avg: number | null;
  gross_margin: number | null;
  net_margin: number | null;
  revenue_cagr_3y: number | null;
  eps_cagr_3y: number | null;
  net_debt_to_ebitda: number | null;
  debt_to_equity: number | null;
  piotroski_f: number | null;
  dividend_yield: number | null;
  return_1y: number | null;
  fcf_to_net_income?: number | null;
}

function toNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function percentile(values: number[], target: number, higherIsBetter = true): number {
  if (values.length === 0) return 50;
  const sorted = [...values].sort((a, b) => a - b);
  let below = 0;
  for (const v of sorted) {
    if (v < target) below++;
  }
  const pct = Math.round((below / sorted.length) * 100);
  return higherIsBetter ? pct : 100 - pct;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function scoreToGrade(score: number): string {
  if (score >= 90) return "A+";
  if (score >= 82) return "A";
  if (score >= 74) return "A-";
  if (score >= 66) return "B+";
  if (score >= 58) return "B";
  if (score >= 50) return "B-";
  if (score >= 42) return "C+";
  if (score >= 34) return "C";
  if (score >= 25) return "D";
  return "F";
}

export async function GET(
  req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const clean = ticker.trim().toUpperCase();
  const { searchParams } = new URL(req.url);
  const customPeersParam = searchParams.get("peers");

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const selectCols =
    "ticker, name, sector, industry, price, market_cap_m, pe_ttm, forward_pe, ev_ebitda, p_fcf, fcf_yield, roic, roic_5y_avg, operating_margin, operating_margin_5y_avg, gross_margin, net_margin, revenue_cagr_3y, eps_cagr_3y, net_debt_to_ebitda, debt_to_equity, piotroski_f, dividend_yield, return_1y";

  const { data: targetRow, error: targetErr } = await sb
    .from("screener_universe")
    .select(selectCols)
    .eq("ticker", clean)
    .maybeSingle();

  if (targetErr) {
    return NextResponse.json(
      { error: `DB 조회 오류: ${targetErr.message}` },
      { status: 500 }
    );
  }

  if (!targetRow) {
    return NextResponse.json(
      { error: `${clean} 종목은 스크리너 유니버스에 없습니다.` },
      { status: 404 }
    );
  }

  const target = targetRow as unknown as UniverseRow;

  // Fetch sector cohort for percentiles and auto peer matching
  let cohortQuery = sb.from("screener_universe").select(selectCols).limit(600);
  if (target.sector) {
    cohortQuery = cohortQuery.eq("sector", target.sector);
  }
  const { data: cohortData } = await cohortQuery;
  const cohort = (cohortData ?? []) as unknown as UniverseRow[];

  // Auto-matched peers: same industry first, then same sector, ranked by proximity in log(marketCap)
  const targetMcap = Math.max(10, toNum(target.market_cap_m) ?? 1000);
  const targetLogMcap = Math.log10(targetMcap);

  let peers: UniverseRow[] = [];
  if (customPeersParam) {
    const reqTickers = Array.from(
      new Set(
        customPeersParam
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => s && s !== clean)
      )
    ).slice(0, 10);
    if (reqTickers.length > 0) {
      const { data: customRows } = await sb
        .from("screener_universe")
        .select(selectCols)
        .in("ticker", reqTickers);
      peers = (customRows ?? []) as unknown as UniverseRow[];
    }
  } else {
    const candidates = cohort
      .filter((r) => r.ticker !== clean && (toNum(r.market_cap_m) ?? 0) > 50)
      .map((r) => {
        const sameIndustry =
          target.industry && r.industry && r.industry === target.industry ? 0 : 1;
        const mcapDist = Math.abs(
          Math.log10(Math.max(10, toNum(r.market_cap_m) ?? 100)) - targetLogMcap
        );
        return { row: r, score: sameIndustry * 3 + mcapDist };
      })
      .sort((a, b) => a.score - b.score);
    peers = candidates.slice(0, 7).map((c) => c.row);
  }

  // Compute Industry Percentiles (Vs Industry & Vs 5Y Avg)
  const metricConfigs: Array<{
    key: keyof UniverseRow;
    label: string;
    unit: string;
    higherIsBetter: boolean;
    histKey?: keyof UniverseRow;
  }> = [
    {
      key: "roic",
      label: "ROIC (투하자본수익률)",
      unit: "%",
      higherIsBetter: true,
      histKey: "roic_5y_avg",
    },
    {
      key: "operating_margin",
      label: "영업이익률",
      unit: "%",
      higherIsBetter: true,
      histKey: "operating_margin_5y_avg",
    },
    {
      key: "fcf_yield",
      label: "FCF Yield",
      unit: "%",
      higherIsBetter: true,
    },
    {
      key: "forward_pe",
      label: "Forward P/E",
      unit: "x",
      higherIsBetter: false,
    },
    {
      key: "revenue_cagr_3y",
      label: "매출 3년 CAGR",
      unit: "%",
      higherIsBetter: true,
    },
    {
      key: "net_debt_to_ebitda",
      label: "순부채 / EBITDA",
      unit: "x",
      higherIsBetter: false,
    },
  ];

  const contextBars = metricConfigs.map((mc) => {
    const val = toNum(target[mc.key]);
    const validCohort = cohort
      .map((r) => toNum(r[mc.key]))
      .filter(
        (v): v is number =>
          v != null &&
          (mc.key === "forward_pe" ? v > 0 && v < 150 : Math.abs(v) < 300)
      );
    const sectorMed = median(validCohort);
    const pctVsIndustry =
      val != null && validCohort.length >= 5
        ? percentile(validCohort, val, mc.higherIsBetter)
        : null;
    const hist5y = mc.histKey ? toNum(target[mc.histKey]) : null;
    return {
      key: mc.key,
      label: mc.label,
      unit: mc.unit,
      value: val != null ? Number(val.toFixed(1)) : null,
      sectorMedian: sectorMed != null ? Number(sectorMed.toFixed(1)) : null,
      percentileVsIndustry: pctVsIndustry,
      hist5yAvg: hist5y != null ? Number(hist5y.toFixed(1)) : null,
    };
  });

  // 5-Axis Factor Grades (SA Factor Grades + GuruFocus 5-Axis style)
  const getPct = (key: string) =>
    contextBars.find((b) => b.key === key)?.percentileVsIndustry ?? 50;

  const profScore = Math.round((getPct("roic") + getPct("operating_margin")) / 2);
  const growthScore = getPct("revenue_cagr_3y");
  const valScore = Math.round((getPct("fcf_yield") + getPct("forward_pe")) / 2);
  const fScoreVal = toNum(target.piotroski_f);
  const strengthScore = Math.round(
    (getPct("net_debt_to_ebitda") +
      (fScoreVal != null ? (fScoreVal / 9) * 100 : 50)) /
      2
  );
  const cashScore = getPct("fcf_yield");
  const overallScore = Math.round(
    profScore * 0.3 +
      growthScore * 0.2 +
      valScore * 0.2 +
      strengthScore * 0.15 +
      cashScore * 0.15
  );

  const factorGrades = [
    { key: "profitability", label: "수익성 (Profitability)", score: profScore, grade: scoreToGrade(profScore) },
    { key: "growth", label: "성장성 (Growth)", score: growthScore, grade: scoreToGrade(growthScore) },
    { key: "valuation", label: "밸류에이션 (Valuation)", score: valScore, grade: scoreToGrade(valScore) },
    { key: "strength", label: "재무건전성 (Strength)", score: strengthScore, grade: scoreToGrade(strengthScore) },
    { key: "cash", label: "현금창출력 (Cash Flow)", score: cashScore, grade: scoreToGrade(cashScore) },
  ];

  // Rule-Based ProTips (InvestingPro style: clickable drill-down with Peer Benchmarks!)
  const peerSet = [target, ...peers];
  const makePeerBars = (key: keyof UniverseRow) => {
    const bars = peerSet
      .map((r) => ({
        ticker: r.ticker,
        value: toNum(r[key]),
        isTarget: r.ticker === clean,
      }))
      .filter((b): b is { ticker: string; value: number; isTarget: boolean } => b.value != null);
    const avg =
      bars.length > 0
        ? Number((bars.reduce((s, b) => s + b.value, 0) / bars.length).toFixed(1))
        : null;
    return { bars, avg };
  };

  const proTips: Array<{
    id: string;
    tone: "bull" | "bear" | "neutral";
    headline: string;
    whatItMeans: string;
    metricLabel: string;
    unit: string;
    peerAverage: number | null;
    peerBars: Array<{ ticker: string; value: number; isTarget: boolean }>;
  }> = [];

  const roicVal = toNum(target.roic);
  const roicPct = getPct("roic");
  if (roicVal != null) {
    const pb = makePeerBars("roic");
    if (roicVal >= 18 || roicPct >= 75) {
      proTips.push({
        id: "roic-high",
        tone: "bull",
        headline: `ROIC ${roicVal.toFixed(1)}%: 동종 섹터 상위 ${Math.max(1, 100 - roicPct)}%의 높은 자본효율`,
        whatItMeans:
          "투하된 자본 대비 창출하는 영업이익이 업계 최상위권입니다. 강력한 경제적 해자(Moat)와 재투자 복리 능력을 시사합니다.",
        metricLabel: "ROIC (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (roicVal < 8) {
      proTips.push({
        id: "roic-low",
        tone: "bear",
        headline: `ROIC ${roicVal.toFixed(1)}%: 자본비용(WACC) 대비 수익성 점검 필요`,
        whatItMeans:
          "투하자본수익률이 한 자릿수에 머물러 있어, 성장하더라도 주주 가치가 비례해 늘어나지 않을 수 있습니다.",
        metricLabel: "ROIC (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  const opM = toNum(target.operating_margin);
  const opM5y = toNum(target.operating_margin_5y_avg);
  if (opM != null) {
    const pb = makePeerBars("operating_margin");
    if (opM5y != null && opM >= opM5y + 2) {
      proTips.push({
        id: "opm-expand",
        tone: "bull",
        headline: `영업이익률 ${opM.toFixed(1)}%: 5년 평균(${opM5y.toFixed(1)}%) 대비 마진 확장 추세`,
        whatItMeans:
          "최근 영업이익률이 장기 평균보다 개선되고 있습니다. 영업 레버리지 또는 가격 결정력이 작동하는 긍정적 신호입니다(일회성 항목 여부 확인 권장).",
        metricLabel: "영업이익률 (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (opM5y != null && opM <= opM5y - 3) {
      proTips.push({
        id: "opm-compress",
        tone: "bear",
        headline: `영업이익률 ${opM.toFixed(1)}%: 5년 평균(${opM5y.toFixed(1)}%) 대비 마진 압박`,
        whatItMeans:
          "수익성이 과거 평균보다 하락했습니다. 일시적 투자 사이클인지 구조적 경쟁 심화인지 공시와 어닝콜로 검증이 필요합니다.",
        metricLabel: "영업이익률 (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  const fcfY = toNum(target.fcf_yield);
  if (fcfY != null) {
    const pb = makePeerBars("fcf_yield");
    if (fcfY >= 5) {
      proTips.push({
        id: "fcf-high",
        tone: "bull",
        headline: `FCF Yield ${fcfY.toFixed(1)}%: 시가총액 대비 풍부한 잉여현금흐름`,
        whatItMeans:
          "현재 주가 대비 매년 벌어들이는 현금 비중이 높아 자사주 매입·배당·부채 상환 여력이 충분합니다.",
        metricLabel: "FCF Yield (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (fcfY < 2) {
      proTips.push({
        id: "fcf-low",
        tone: "bear",
        headline: `FCF Yield ${fcfY.toFixed(1)}%: 높은 밸류에이션 또는 대규모 CapEx 국면`,
        whatItMeans:
          "현재 주가 대비 잉여현금 수익률이 낮습니다. 공격적 설비투자(성장 CapEx) 때문인지, 주가가 과열된 것인지 구분해야 합니다.",
        metricLabel: "FCF Yield (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  const fwdPe = toNum(target.forward_pe);
  const peBar = contextBars.find((b) => b.key === "forward_pe");
  if (fwdPe != null && fwdPe > 0 && peBar?.sectorMedian) {
    const pb = makePeerBars("forward_pe");
    const prem = ((fwdPe - peBar.sectorMedian) / peBar.sectorMedian) * 100;
    if (prem <= -15) {
      proTips.push({
        id: "pe-cheap",
        tone: "bull",
        headline: `Forward P/E ${fwdPe.toFixed(1)}x: 섹터 중앙값(${peBar.sectorMedian}x) 대비 ${Math.abs(prem).toFixed(0)}% 할인`,
        whatItMeans:
          "동종 섹터 평균보다 낮은 배수에 거래되고 있습니다. 펀더멘털 훼손이 없다면 밸류에이션 리레이팅 여지가 있습니다.",
        metricLabel: "Forward P/E (x)",
        unit: "x",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (prem >= 30) {
      proTips.push({
        id: "pe-rich",
        tone: "bear",
        headline: `Forward P/E ${fwdPe.toFixed(1)}x: 섹터 중앙값(${peBar.sectorMedian}x) 대비 +${prem.toFixed(0)}% 프리미엄`,
        whatItMeans:
          "시장 기대치가 높게 반영된 구간입니다. 성장률이 기대치에 소폭만 못 미쳐도 멀티플 축소 리스크가 있습니다.",
        metricLabel: "Forward P/E (x)",
        unit: "x",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  const ndEbitda = toNum(target.net_debt_to_ebitda);
  if (ndEbitda != null) {
    const pb = makePeerBars("net_debt_to_ebitda");
    if (ndEbitda <= 0) {
      proTips.push({
        id: "net-cash",
        tone: "bull",
        headline: `순현금 재무구조 (순부채/EBITDA ${ndEbitda.toFixed(1)}x): 부채 리스크 극소`,
        whatItMeans:
          "보유 현금이 총부채보다 많습니다. 경기 침체나 고금리 환경에서도 생존력이 뛰어나고 위기 시 자사주 매입 여력이 큽니다.",
        metricLabel: "순부채/EBITDA (x)",
        unit: "x",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (ndEbitda >= 3.5) {
      proTips.push({
        id: "high-leverage",
        tone: "bear",
        headline: `레버리지 주의 (순부채/EBITDA ${ndEbitda.toFixed(1)}x): 차입 부담 점검 필요`,
        whatItMeans:
          "EBITDA 대비 순부채가 3.5배를 넘습니다. 금리 재조달 비용과 부채 만기 스케줄을 10-K 주석에서 확인해야 합니다.",
        metricLabel: "순부채/EBITDA (x)",
        unit: "x",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  if (fScoreVal != null) {
    const pb = makePeerBars("piotroski_f");
    if (fScoreVal >= 7) {
      proTips.push({
        id: "fscore-strong",
        tone: "bull",
        headline: `Piotroski F-Score ${fScoreVal}/9: 수익성·레버리지·효율성 지표 탄탄`,
        whatItMeans:
          "재무 건전성 9개 체크리스트 중 7개 이상을 통과했습니다. 회계적 이익 품질과 현금흐름이 건전한 상태입니다.",
        metricLabel: "Piotroski F-Score",
        unit: "점",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (fScoreVal <= 3) {
      proTips.push({
        id: "fscore-weak",
        tone: "bear",
        headline: `Piotroski F-Score ${fScoreVal}/9: 재무 추세 약화 경고`,
        whatItMeans:
          "수익성·현금흐름·부채 추세 지표 다수가 하락 방향입니다. 저평가처럼 보여도 가치 함정(Value Trap) 여부를 반드시 점검하세요.",
        metricLabel: "Piotroski F-Score",
        unit: "점",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  const rev3y = toNum(target.revenue_cagr_3y);
  if (rev3y != null) {
    const pb = makePeerBars("revenue_cagr_3y");
    if (rev3y >= 15) {
      proTips.push({
        id: "rev-fast",
        tone: "bull",
        headline: `3년 연평균 매출 성장률 +${rev3y.toFixed(1)}%: 두 자릿수 고성장 지속`,
        whatItMeans:
          "최근 3년간 탄탄한 탑라인 성장을 입증했습니다. 시장 점유율 확대가 이어지는지 분기별 추이를 확인하세요.",
        metricLabel: "매출 3Y CAGR (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    } else if (rev3y < 0) {
      proTips.push({
        id: "rev-shrink",
        tone: "bear",
        headline: `3년 연평균 매출 성장률 ${rev3y.toFixed(1)}%: 외형 역성장 구간`,
        whatItMeans:
          "최근 3년 매출이 감소 추세입니다. 산업 구조적 침체인지 일시적 사업부 매각인지 확인이 필요합니다.",
        metricLabel: "매출 3Y CAGR (%)",
        unit: "%",
        peerAverage: pb.avg,
        peerBars: pb.bars,
      });
    }
  }

  return NextResponse.json({
    target,
    peers,
    sectorCohortSize: cohort.length,
    overallScore,
    overallGrade: scoreToGrade(overallScore),
    factorGrades,
    contextBars,
    proTips,
  });
}
