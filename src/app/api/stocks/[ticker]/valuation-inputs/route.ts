import { NextResponse } from "next/server";
import { getTickerValuationBaseline } from "@/lib/sec-timeseries";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function GET(
  _req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const clean = ticker.trim().toUpperCase();

  try {
    const baseline = await getTickerValuationBaseline(clean);

    // Enrich with screener_universe forward_pe / price if missing
    let forwardPe: number | null = null;
    let companyName: string = clean;
    if (isSupabaseServerConfigured()) {
      const sb = await createSupabaseServerClient();
      const { data: uRow } = await sb
        .from("screener_universe")
        .select("name, price, forward_pe, pe_ttm, ev_fcf, market_cap_m")
        .eq("ticker", clean)
        .maybeSingle();
      if (uRow) {
        if (uRow.name) companyName = String(uRow.name);
        if (uRow.forward_pe != null) forwardPe = Number(uRow.forward_pe);
        if (baseline.currentPrice == null && uRow.price != null) {
          baseline.currentPrice = Number(uRow.price);
        }
        if (baseline.marketCapM == null && uRow.market_cap_m != null) {
          baseline.marketCapM = Number(uRow.market_cap_m);
        }
      }
    }

    return NextResponse.json({
      ...baseline,
      companyName,
      forwardPe,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "밸류에이션 기초 데이터를 불러오지 못했습니다.",
      },
      { status: 500 }
    );
  }
}
