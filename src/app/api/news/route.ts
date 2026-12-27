import { NextResponse } from "next/server";
import { NewsItem } from "@/lib/types";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchFinnhubNews(ticker: string, limit: number): Promise<NewsItem[]> {
  const key = process.env.FINNHUB_API_KEY?.trim();
  if (!key || !/^[A-Z.-]{1,8}$/.test(ticker)) return [];
  const to = new Date().toISOString().slice(0, 10);
  const fromDate = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
  try {
    const res = await fetch(
      `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(
        ticker
      )}&from=${fromDate}&to=${to}&token=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      headline?: string;
      summary?: string;
      source?: string;
      url?: string;
      datetime?: number;
    }>;
    return rows
      .slice(0, limit)
      .filter((r) => r.headline && r.url)
      .map((r) => ({
        ticker,
        title: r.headline!.trim(),
        summary: (r.summary ?? "").trim().slice(0, 320),
        source: r.source ?? "Finnhub",
        url: r.url!,
        category: "news" as const,
        published_at: r.datetime
          ? new Date(r.datetime * 1000).toISOString()
          : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

async function fetchYahooRssNews(symbol: string, label: string, limit: number): Promise<NewsItem[]> {
  try {
    const res = await fetch(
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
        symbol
      )}&region=US&lang=en-US`,
      {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items: NewsItem[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null && items.length < limit) {
      const block = m[1];
      const title = decodeXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
      const link = decodeXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "");
      const desc = decodeXmlEntities(
        block.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? ""
      );
      const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "";
      const pubDate = pubRaw ? new Date(pubRaw) : new Date();
      const published_at = Number.isNaN(pubDate.getTime())
        ? new Date().toISOString()
        : pubDate.toISOString();
      if (title && link) {
        items.push({
          ticker: label,
          title,
          summary: desc.slice(0, 320),
          source: "Yahoo Finance",
          url: link,
          category: "news",
          published_at,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchGoogleNewsRss(query: string, label: string, limit: number): Promise<NewsItem[]> {
  try {
    const searchQ = `${query} stock OR earnings`;
    const res = await fetch(
      `https://news.google.com/rss/search?q=${encodeURIComponent(
        searchQ
      )}&hl=en-US&gl=US&ceid=US:en`,
      {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(9000),
      }
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const items: NewsItem[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRe.exec(xml)) !== null && items.length < limit) {
      const block = m[1];
      const title = decodeXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
      const link = decodeXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "");
      const source =
        decodeXmlEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "") ||
        "Google News";
      const pubRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "";
      const pubDate = pubRaw ? new Date(pubRaw) : new Date();
      const published_at = Number.isNaN(pubDate.getTime())
        ? new Date().toISOString()
        : pubDate.toISOString();
      if (title && link) {
        items.push({
          ticker: label,
          title,
          summary: "",
          source,
          url: link,
          category: "news",
          published_at,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get("ticker") || searchParams.get("q") || "").trim();
  const limit = Math.min(20, Number(searchParams.get("limit") || "12"));
  if (!rawQuery) {
    return NextResponse.json({ error: "ticker or q is required" }, { status: 400 });
  }

  const label = rawQuery.toUpperCase();
  let items = await fetchFinnhubNews(label, limit);

  if (items.length === 0 && /^[A-Z0-9.-]{1,10}$/.test(label)) {
    items = await fetchYahooRssNews(label, label, limit);
  }

  // Fallback to Google News RSS so company names & international stocks (e.g., LVMH) ALWAYS return news
  if (items.length === 0) {
    items = await fetchGoogleNewsRss(rawQuery, label, limit);
  }

  // Persist into Supabase stock_news if this ticker exists in user's stocks table
  if (isSupabaseServerConfigured() && items.length > 0) {
    try {
      const sb = await createSupabaseServerClient();
      const { data: st } = await sb
        .from("stocks")
        .select("id")
        .eq("ticker", label)
        .maybeSingle();
      if (st?.id) {
        await sb.from("stock_news").upsert(
          items.map((n) => ({
            stock_id: st.id,
            ticker: n.ticker,
            title: n.title,
            summary: n.summary,
            source: n.source,
            url: n.url,
            category: n.category,
            published_at: n.published_at,
          })),
          { onConflict: "url", ignoreDuplicates: true }
        );
      }
    } catch {
      // non-fatal
    }
  }

  return NextResponse.json({ ticker: label, items });
}
