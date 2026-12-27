import { NextResponse } from "next/server";
import {
  buildMultiMetricSeries,
  ChartFrequency,
  ChartRange,
} from "@/lib/sec-timeseries";

export const maxDuration = 60;

const VALID_RANGES = new Set<ChartRange>(["6M", "1Y", "3Y", "5Y", "10Y", "MAX"]);
const VALID_FREQ = new Set<ChartFrequency>([
  "daily",
  "ttm",
  "quarterly",
  "annual",
]);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tickersRaw = searchParams.get("tickers") ?? "GOOGL";
  const metricsRaw =
    searchParams.get("metrics") ?? "price_close,roic,operating_margin,fcf_yield";
  const rangeParam = (searchParams.get("range") ?? "5Y").toUpperCase() as ChartRange;
  const freqParam = (searchParams.get("frequency") ?? "daily").toLowerCase() as ChartFrequency;

  const tickers = tickersRaw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 6);
  const metrics = metricsRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);

  if (tickers.length === 0 || metrics.length === 0) {
    return NextResponse.json(
      { error: "종목과 지표를 최소 1개 이상 선택해 주세요." },
      { status: 400 }
    );
  }

  const range: ChartRange = VALID_RANGES.has(rangeParam) ? rangeParam : "5Y";
  const frequency: ChartFrequency = VALID_FREQ.has(freqParam)
    ? freqParam
    : "daily";

  try {
    const result = await buildMultiMetricSeries({
      tickers,
      metrics,
      range,
      frequency,
    });
    return NextResponse.json({
      tickers,
      metrics,
      range,
      frequency,
      sources: result.sources,
      points: result.points,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "차트 데이터를 불러오지 못했습니다.",
        points: [],
        sources: {},
      },
      { status: 500 }
    );
  }
}
