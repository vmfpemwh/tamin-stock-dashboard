import { NextResponse } from "next/server";
import { SourceLinkItem, SourceLinksPayload } from "@/lib/types";
import { getSecCik, getSecUserAgent } from "@/lib/sec";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

const SEC_UA = getSecUserAgent();

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

interface FiscalQuarter {
  year: number;
  quarter: number;
  filed: string;
}

/**
 * Derive exact fiscal (year, quarter) periods for the past 3 years using SEC EDGAR
 * submissions (10-Q / 10-K reportDate + fiscalYearEnd). Works accurately even for
 * non-calendar fiscal year companies (e.g. ADBE Nov-end, TJX Jan-end).
 */
function buildFiscalQuartersFromSec(
  forms: string[],
  filingDates: string[],
  reportDates: string[],
  fiscalYearEnd: string | undefined,
  cutoff3y: string
): FiscalQuarter[] {
  // fiscalYearEnd is "MMDD" e.g. "1231", "0131", "1130"
  const fyeMonth = fiscalYearEnd ? Number(fiscalYearEnd.slice(0, 2)) : 12;
  const seen = new Set<string>();
  const out: FiscalQuarter[] = [];

  for (let i = 0; i < forms.length; i++) {
    const form = forms[i];
    if (form !== "10-Q" && form !== "10-K") continue;
    const filed = filingDates[i] ?? "";
    if (!filed || filed < cutoff3y) continue;
    const rep = reportDates[i] || filed;
    const repYear = Number(rep.slice(0, 4));
    const repMonth = Number(rep.slice(5, 7));
    if (!repYear || !repMonth) continue;

    // Fiscal year label: if FY ends Jan-May (e.g. Jan 31), FY year matches the ending calendar year
    // e.g. TJX reportDate 2026-01-31 -> FY2026 Q4; reportDate 2026-10-31 -> FY2027 Q3
    let fy = repYear;
    if (fyeMonth <= 5 && repMonth > fyeMonth) {
      fy = repYear + 1;
    }

    let q: number;
    if (form === "10-K") {
      q = 4;
    } else {
      // Months elapsed since FY start month
      const fyStartMonth = (fyeMonth % 12) + 1;
      const offset = (repMonth - fyStartMonth + 12) % 12; // 0..11
      q = Math.min(3, Math.floor(offset / 3) + 1);
    }

    const key = `${fy}-Q${q}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ year: fy, quarter: q, filed });
    }
    if (out.length >= 12) break;
  }

  return out.sort((a, b) =>
    b.year !== a.year ? b.year - a.year : b.quarter - a.quarter
  );
}

function buildCalendarFallbackQuarters(count = 12): FiscalQuarter[] {
  const now = new Date();
  // Latest completed quarter is typically current quarter - 1
  let y = now.getUTCFullYear();
  let q = Math.floor(now.getUTCMonth() / 3); // 0..3 -> if 0, prev year Q4
  if (q === 0) {
    y -= 1;
    q = 4;
  }
  const out: FiscalQuarter[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ year: y, quarter: q, filed: "" });
    q -= 1;
    if (q === 0) {
      q = 4;
      y -= 1;
    }
  }
  return out;
}

async function fetchPublicTranscriptLinks(
  ticker: string
): Promise<SourceLinkItem[]> {
  const out: SourceLinkItem[] = [];
  const seen = new Set<string>();

  const parseRss = (xml: string, defaultNote: string) => {
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null) {
      const block = m[1];
      const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
      const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "");
      const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "";
      if (!/earnings call transcript|q[1-4]\s*20\d{2}.*transcript/i.test(title)) {
        continue;
      }
      if (title && link && !seen.has(link)) {
        seen.add(link);
        const d = new Date(pubRaw);
        out.push({
          label: title,
          date: Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10),
          form: "Public Transcript",
          url: link,
          note: defaultNote,
        });
      }
    }
  };

  try {
    const res = await fetch(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
        ticker
      )}&region=US&lang=en-US`,
      { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(6000) }
    );
    if (res.ok) parseRss(await res.text(), "공개 원문 (Motley Fool 등)");
  } catch {
    // ignore
  }

  return out.slice(0, 6);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();
  const { searchParams } = new URL(request.url);
  const refresh = searchParams.get("refresh") === "1";

  let existingCustomCalls: SourceLinkItem[] = [];

  if (isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    const { data: st } = await sb
      .from("stocks")
      .select("source_links_json, source_links_updated_at")
      .eq("ticker", upper)
      .maybeSingle();

    const cached = st?.source_links_json as SourceLinksPayload | null;
    if (cached?.earnings_calls) {
      existingCustomCalls = cached.earnings_calls.filter((x) =>
        x.note?.includes("직접 추가")
      );
    }
    if (
      !refresh &&
      cached &&
      cached.fetched_at &&
      (cached.ten_k?.length || cached.ten_q?.length || cached.earnings_calls?.length)
    ) {
      return NextResponse.json({ sources: cached });
    }
  }

  const now = new Date();
  const fiveYearsAgo = new Date(now);
  fiveYearsAgo.setFullYear(now.getFullYear() - 5);
  const threeYearsAgo = new Date(now);
  threeYearsAgo.setFullYear(now.getFullYear() - 3);
  const cutoff5y = fiveYearsAgo.toISOString().slice(0, 10);
  const cutoff3y = threeYearsAgo.toISOString().slice(0, 10);

  const tenK: SourceLinkItem[] = [];
  const tenQ: SourceLinkItem[] = [];
  const eightK: SourceLinkItem[] = [];
  let fiscalQuarters: FiscalQuarter[] = [];
  let cik: string | null = null;

  try {
    cik = await getSecCik(upper);
    if (cik) {
      const res = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, {
        headers: { "User-Agent": SEC_UA },
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const sub = await res.json();
        const rec = sub.filings?.recent ?? {};
        const forms: string[] = rec.form ?? [];
        const dates: string[] = rec.filingDate ?? [];
        const reportDates: string[] = rec.reportDate ?? [];
        const accessions: string[] = rec.accessionNumber ?? [];
        const primaryDocs: string[] = rec.primaryDocument ?? [];
        const itemsList: Array<string[] | string> = rec.items ?? [];
        const cikNum = String(Number(cik));

        fiscalQuarters = buildFiscalQuartersFromSec(
          forms,
          dates,
          reportDates,
          sub.fiscalYearEnd,
          cutoff3y
        );

        for (let i = 0; i < forms.length; i++) {
          const form = forms[i];
          const filed = dates[i] ?? "";
          const repDate = reportDates[i] || filed;
          const accClean = (accessions[i] ?? "").replace(/-/g, "");
          const doc = primaryDocs[i] ?? "";
          if (!accClean || !doc) continue;
          const url = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accClean}/${doc}`;

          if (
            (form === "10-K" || form === "20-F") &&
            filed >= cutoff5y &&
            tenK.length < 6
          ) {
            tenK.push({
              label: `${upper} ${form} (FY${repDate.slice(0, 4)}, 공시일 ${filed})`,
              date: filed,
              form,
              url,
            });
          } else if (
            (form === "10-Q" || form === "6-K") &&
            filed >= cutoff3y &&
            tenQ.length < 14
          ) {
            tenQ.push({
              label: `${upper} ${form} (${repDate}, 공시일 ${filed})`,
              date: filed,
              form,
              url,
            });
          } else if (form === "8-K" && filed >= cutoff3y && eightK.length < 18) {
            const rawItems = itemsList[i];
            const itemStr = Array.isArray(rawItems)
              ? rawItems.join(", ")
              : String(rawItems ?? "");
            const isEarnings = itemStr.includes("2.02");
            if (isEarnings || eightK.length < 10) {
              eightK.push({
                label: `${upper} 8-K ${
                  isEarnings
                    ? "(실적발표 Item 2.02)"
                    : itemStr
                    ? `(Item ${itemStr})`
                    : ""
                } - ${filed}`,
                date: filed,
                form: "8-K",
                url,
                note: isEarnings ? "실적 보도자료" : undefined,
              });
            }
          }
        }
      }
    }
  } catch {
    // non-fatal
  }

  // Generate deterministic roic.ai quarterly URLs (verified pattern: /quote/{TICKER}/transcripts/{YEAR}-year/{Q}-quarter)
  if (fiscalQuarters.length === 0) {
    fiscalQuarters = buildCalendarFallbackQuarters(12);
  }

  const roicQuarterItems: SourceLinkItem[] = fiscalQuarters.map((fq) => ({
    label: `${upper} FY${fq.year} Q${fq.quarter} 어닝콜 트랜스크립트`,
    date: fq.filed || `${fq.year}-Q${fq.quarter}`,
    form: "roic.ai",
    url: `https://www.roic.ai/quote/${upper}/transcripts/${fq.year}-year/${fq.quarter}-quarter`,
    note: "roic.ai 자동 생성",
  }));

  const publicCalls = await fetchPublicTranscriptLinks(upper);
  const roicHubUrl = `https://www.roic.ai/quote/${upper}/transcripts`;

  const mergedCallsMap = new Map<string, SourceLinkItem>();
  for (const c of [...existingCustomCalls, ...roicQuarterItems, ...publicCalls]) {
    if (!mergedCallsMap.has(c.url)) mergedCallsMap.set(c.url, c);
  }

  const payload: SourceLinksPayload = {
    fetched_at: now.toISOString(),
    sec_cik: cik ?? undefined,
    ten_k: tenK,
    ten_q: tenQ,
    eight_k: eightK,
    earnings_calls: Array.from(mergedCallsMap.values()),
    roic_transcripts_url: roicHubUrl,
  };

  if (isSupabaseServerConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      await sb
        .from("stocks")
        .update({
          source_links_json: payload,
          source_links_updated_at: payload.fetched_at,
        })
        .eq("ticker", upper);
    } catch {
      // non-fatal
    }
  }

  return NextResponse.json({ sources: payload });
}

// Add single or bulk (multi-line) transcript URLs
export async function PATCH(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();
  const body = await request.json();

  const sb = await createSupabaseServerClient();
  const { data: st } = await sb
    .from("stocks")
    .select("source_links_json")
    .eq("ticker", upper)
    .maybeSingle();

  const current: SourceLinksPayload =
    (st?.source_links_json as SourceLinksPayload) || {
      fetched_at: new Date().toISOString(),
      ten_k: [],
      ten_q: [],
      eight_k: [],
      earnings_calls: [],
      roic_transcripts_url: `https://www.roic.ai/quote/${upper}/transcripts`,
    };

  const incoming: SourceLinkItem[] = [];

  if (typeof body.bulk_urls === "string") {
    const lines = body.bulk_urls
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter((l: string) => l.startsWith("http"));
    lines.forEach((u: string, idx: number) => {
      const qMatch = u.match(/(20\d{2}[-_/]?year\/[1-4]-quarter|20\d{2}[-_/]?q[1-4]|q[1-4][-_/]?20\d{2})/i);
      const label = qMatch
        ? `${upper} 어닝콜 (${qMatch[0]})`
        : `${upper} 어닝콜 링크 #${idx + 1}`;
      incoming.push({
        label,
        date: new Date().toISOString().slice(0, 10),
        form: u.includes("roic.ai") ? "roic.ai" : "Earnings Call",
        url: u,
        note: "직접 추가",
      });
    });
  } else if (body.url) {
    const u = String(body.url).trim();
    incoming.push({
      label: String(body.label || `${upper} 어닝콜 트랜스크립트`).trim(),
      date: String(body.date || new Date().toISOString().slice(0, 10)),
      form: u.includes("roic.ai") ? "roic.ai" : "Earnings Call",
      url: u,
      note: "직접 추가",
    });
  }

  if (incoming.length === 0) {
    return NextResponse.json(
      { error: "유효한 URL(https://...)을 입력해 주세요." },
      { status: 400 }
    );
  }

  const incomingUrls = new Set(incoming.map((x) => x.url));
  current.earnings_calls = [
    ...incoming,
    ...(current.earnings_calls || []).filter((x) => !incomingUrls.has(x.url)),
  ];

  await sb
    .from("stocks")
    .update({
      source_links_json: current,
      source_links_updated_at: new Date().toISOString(),
    })
    .eq("ticker", upper);

  return NextResponse.json({ sources: current });
}

// Delete a specific link from any group (ten_k, ten_q, eight_k, earnings_calls)
export async function DELETE(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();
  const { searchParams } = new URL(request.url);
  const group = searchParams.get("group") as
    | "ten_k"
    | "ten_q"
    | "eight_k"
    | "earnings_calls"
    | null;
  const url = searchParams.get("url");

  if (!group || !url) {
    return NextResponse.json(
      { error: "group and url are required" },
      { status: 400 }
    );
  }

  const sb = await createSupabaseServerClient();
  const { data: st } = await sb
    .from("stocks")
    .select("source_links_json")
    .eq("ticker", upper)
    .maybeSingle();

  const current = st?.source_links_json as SourceLinksPayload | null;
  if (!current || !Array.isArray(current[group])) {
    return NextResponse.json({ error: "No source list found" }, { status: 404 });
  }

  current[group] = current[group].filter((item) => item.url !== url);

  await sb
    .from("stocks")
    .update({
      source_links_json: current,
      source_links_updated_at: new Date().toISOString(),
    })
    .eq("ticker", upper);

  return NextResponse.json({ sources: current });
}
