import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { getSecCik, getSecUserAgent } from "@/lib/sec";

async function fetchLiveQuotes(
  tickers: string[]
): Promise<Map<string, { price: number | null; low52w: number | null }>> {
  const map = new Map<string, { price: number | null; low52w: number | null }>();
  if (tickers.length === 0) return map;
  try {
    const mod = await import("yahoo-finance2");
    const YahooFinance = mod.default as unknown as {
      new (opts?: Record<string, unknown>): {
        quote: (syms: string[]) => Promise<Array<Record<string, unknown>>>;
      };
      quote?: (syms: string[]) => Promise<Array<Record<string, unknown>>>;
    };
    const yf =
      typeof YahooFinance === "function" && !YahooFinance.quote
        ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
        : YahooFinance;
    const raw = await yf.quote!(tickers);
    const arr = Array.isArray(raw) ? raw : [raw];
    for (const q of arr) {
      const sym = String(q.symbol ?? "").toUpperCase();
      if (!sym) continue;
      map.set(sym, {
        price:
          typeof q.regularMarketPrice === "number" ? q.regularMarketPrice : null,
        low52w:
          typeof q.fiftyTwoWeekLow === "number" ? q.fiftyTwoWeekLow : null,
      });
    }
  } catch {
    // Fallback gracefully to screener_universe prices
  }
  return map;
}

async function runAlertCheck() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ checked: 0, triggered: 0 });
  }
  const sb = await createSupabaseServerClient();
  const { data: alerts, error } = await sb
    .from("price_alerts")
    .select("*")
    .eq("is_active", true);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const active = alerts ?? [];
  if (active.length === 0) {
    return NextResponse.json({ checked: 0, triggered: 0 });
  }

  const tickers = Array.from(
    new Set(active.map((a: { ticker: string }) => a.ticker.toUpperCase()))
  );
  const [liveMap, uRes] = await Promise.all([
    fetchLiveQuotes(tickers),
    sb
      .from("screener_universe")
      .select("ticker, price, forward_pe, fcf_yield")
      .in("ticker", tickers),
  ]);

  const uMap = new Map<string, Record<string, unknown>>();
  for (const r of uRes.data ?? []) {
    uMap.set(String(r.ticker).toUpperCase(), r);
  }

  const nowIso = new Date().toISOString();
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  let triggeredCount = 0;

  for (const a of active) {
    const tk = String(a.ticker).toUpperCase();
    const live = liveMap.get(tk);
    const u = uMap.get(tk);
    const price = live?.price ?? (u?.price != null ? Number(u.price) : null);
    const thresh = a.threshold_value != null ? Number(a.threshold_value) : null;
    const op = String(a.operator ?? "<=");
    const metric = String(a.metric_type ?? "price");

    let observed: number | null = null;
    let hit = false;
    let message = "";

    if (metric === "price" && price != null && thresh != null) {
      observed = Number(price.toFixed(2));
      hit = op === "<=" ? price <= thresh : price >= thresh;
      message = `${tk} 주가가 $${observed}에 도달했습니다 (설정 조건: ${op} $${thresh}).`;
    } else if (metric === "fwd_pe" && u?.forward_pe != null && thresh != null) {
      observed = Number(Number(u.forward_pe).toFixed(2));
      hit = op === "<=" ? observed <= thresh : observed >= thresh;
      message = `${tk} Forward P/E가 ${observed}x에 도달했습니다 (설정 조건: ${op} ${thresh}x).`;
    } else if (metric === "fcf_yield" && u?.fcf_yield != null && thresh != null) {
      observed = Number(Number(u.fcf_yield).toFixed(2));
      hit = op === ">=" ? observed >= thresh : observed <= thresh;
      message = `${tk} FCF Yield가 ${observed}%에 도달했습니다 (설정 조건: ${op} ${thresh}%).`;
    } else if (
      metric === "low_52w_pct" &&
      price != null &&
      live?.low52w &&
      live.low52w > 0 &&
      thresh != null
    ) {
      observed = Number((((price - live.low52w) / live.low52w) * 100).toFixed(1));
      hit = observed <= thresh;
      message = `${tk} 주가가 52주 신저가($${live.low52w.toFixed(2)}) 대비 +${observed}% 이내로 근접했습니다.`;
    } else if (metric === "sec_filing" || metric === "insider_buy") {
      try {
        const cik = await getSecCik(tk);
        if (cik) {
          const subRes = await fetch(
            `https://data.sec.gov/submissions/CIK${cik}.json`,
            { headers: { "User-Agent": getSecUserAgent() }, cache: "no-store" }
          );
          if (subRes.ok) {
            const sub = (await subRes.json()) as {
              filings?: {
                recent?: { form?: string[]; filingDate?: string[] };
              };
            };
            const forms = sub.filings?.recent?.form ?? [];
            const dates = sub.filings?.recent?.filingDate ?? [];
            for (let i = 0; i < Math.min(forms.length, 25); i++) {
              const d = dates[i] ?? "";
              if (d < sevenDaysAgo) break;
              const f = forms[i] ?? "";
              if (metric === "sec_filing" && ["10-K", "10-Q", "8-K"].includes(f)) {
                hit = true;
                message = `${tk} 최근 7일 내 신규 SEC ${f} 공시(${d})가 등록되었습니다.`;
                break;
              }
              if (metric === "insider_buy" && f === "4") {
                hit = true;
                message = `${tk} 최근 7일 내 신규 내부자 거래 Form 4(${d})가 공시되었습니다.`;
                break;
              }
            }
          }
        }
      } catch {
        // ignore SEC transient error
      }
    }

    const patch: Record<string, unknown> = {
      last_checked_at: nowIso,
      last_observed_value: observed,
      updated_at: nowIso,
    };

    // Only create a new log if newly triggered (or last triggered > 24h ago)
    const lastTrigMs = a.last_triggered_at
      ? new Date(String(a.last_triggered_at)).getTime()
      : 0;
    const canLogAgain = Date.now() - lastTrigMs > 24 * 3600 * 1000;

    if (hit) {
      patch.is_triggered = true;
      if (canLogAgain) {
        patch.last_triggered_at = nowIso;
        triggeredCount += 1;
        await sb.from("alert_logs").insert({
          alert_id: a.id,
          ticker: tk,
          metric_type: metric,
          message,
          observed_value: observed,
          threshold_value: thresh,
          is_read: false,
        });
      }
    } else {
      patch.is_triggered = false;
    }

    await sb.from("price_alerts").update(patch).eq("id", a.id);
  }

  return NextResponse.json({
    ok: true,
    checked: active.length,
    triggered: triggeredCount,
  });
}

export async function POST() {
  return runAlertCheck();
}

export async function GET() {
  return runAlertCheck();
}
