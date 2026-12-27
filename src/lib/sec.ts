const SEC_UA =
  process.env.SEC_USER_AGENT || "TaminStockDashboard contact@tamin.local";

let cikMapCache: { ts: number; map: Map<string, string> } | null = null;

export function getSecUserAgent(): string {
  return SEC_UA;
}

export async function getSecCik(ticker: string): Promise<string | null> {
  const upper = ticker.toUpperCase();
  if (!cikMapCache || Date.now() - cikMapCache.ts > 6 * 3600 * 1000) {
    const res = await fetch("https://www.sec.gov/files/company_tickers.json", {
      headers: { "User-Agent": SEC_UA },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<
      string,
      { ticker?: string; cik_str?: number | string }
    >;
    const map = new Map<string, string>();
    for (const v of Object.values(raw)) {
      if (v.ticker && v.cik_str != null) {
        map.set(v.ticker.toUpperCase(), String(v.cik_str).padStart(10, "0"));
      }
    }
    cikMapCache = { ts: Date.now(), map };
  }
  return cikMapCache.map.get(upper) ?? null;
}
