import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  fetchPublicationPosts,
  postMatchesTicker,
  searchGlobalSubstack,
  SubstackPostItem,
  SubstackSource,
  syncSubstackPublicProfile,
} from "@/lib/substack-sync";

export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.toUpperCase();
  const { searchParams } = new URL(req.url);
  const companyName = searchParams.get("company") ?? "";
  const forceSync = searchParams.get("sync") === "1";

  let sources: SubstackSource[] = [];
  let handle = "fredjou";
  let syncInfo: { checked: boolean; public_count: number; added: string[] } = {
    checked: false,
    public_count: 0,
    added: [],
  };

  if (isSupabaseServerConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      const { data: settings } = await sb
        .from("user_settings")
        .select("substack_handle")
        .limit(1)
        .maybeSingle();
      handle = settings?.substack_handle || "fredjou";

      syncInfo = await syncSubstackPublicProfile(sb, handle, forceSync);

      const { data: sRows } = await sb
        .from("substack_sources")
        .select(
          "id, name, base_url, subdomain, category, is_active, auto_discovered"
        )
        .order("is_active", { ascending: false })
        .order("name", { ascending: true });
      sources = (sRows ?? []) as SubstackSource[];
    } catch {
      sources = [];
    }
  }

  const activeSources = sources.filter((s) => s.is_active);
  const mySubUrls = new Set(
    activeSources.map((s) =>
      s.base_url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "")
    )
  );

  // Fetch active subscribed Substack archives + Substack global deep-dive search + Edison free research + Broker thesis articles
  async function fetchEdisonReports(): Promise<
    Array<{ title: string; date: string; url: string; source: string }>
  > {
    try {
      const q = companyName
        ? companyName
            .replace(/\b(Inc\.?|Corp\.?|Corporation|Ltd\.?|Holdings?|Group|Company|PLC)\b/gi, "")
            .trim()
        : upper;
      if (!q || q.length < 3) return [];
      const res = await fetch(
        `https://www.edisongroup.com/wp-json/wp/v2/research?search=${encodeURIComponent(q)}&per_page=5`,
        {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(6000),
        }
      );
      if (!res.ok) return [];
      const arr = await res.json();
      if (!Array.isArray(arr)) return [];
      const kw = q.toLowerCase();
      return arr
        .filter((item: { title?: { rendered?: string }; link?: string }) => {
          const t = String(item?.title?.rendered || "").toLowerCase();
          return (
            item?.link &&
            (t.includes(kw) || t.includes(upper.toLowerCase()))
          );
        })
        .map(
          (item: {
            title?: { rendered?: string };
            date?: string;
            link?: string;
          }) => ({
            title: String(item.title?.rendered || "")
              .replace(/&#8211;|&#8212;/g, "-")
              .replace(/&#8217;/g, "'")
              .replace(/&amp;/g, "&")
              .replace(/<[^>]+>/g, ""),
            date: String(item.date || "").slice(0, 10),
            url: String(item.link || ""),
            source: "Edison Group (무료 풀 리포트)",
          })
        );
    } catch {
      return [];
    }
  }

  async function fetchBrokerResearchArticles(): Promise<
    Array<{ title: string; date: string; url: string; source: string }>
  > {
    try {
      const cleanName = companyName
        .replace(/\b(Inc\.?|Corp\.?|Corporation|Ltd\.?|Holdings?|Group|Company|PLC)\b/gi, "")
        .trim();
      const target =
        cleanName && cleanName.length >= 3
          ? `("${upper}" OR "${cleanName}")`
          : `"${upper}"`;
      const query = `${target} ("Evercore" OR "Goldman Sachs" OR "Morgan Stanley" OR "JPMorgan" OR "Jefferies" OR "Bernstein" OR "B. Riley" OR "Sidoti" OR "Lake Street" OR "Craig-Hallum" OR "initiation" OR "research note")`;
      const res = await fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
        {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!res.ok) return [];
      const xml = await res.text();
      const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
      return blocks.slice(0, 8).map((b) => {
        const tag = (t: string) => {
          const m = b.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)<\\/${t}>`, "i"));
          return m
            ? m[1]
                .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
                .replace(/&amp;/g, "&")
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .trim()
            : "";
        };
        const rawTitle = tag("title");
        const parts = rawTitle.split(" - ");
        const source = parts.length > 1 ? parts.pop()!.trim() : "Research News";
        const title = parts.join(" - ").trim() || rawTitle;
        const dt = tag("pubDate") ? new Date(tag("pubDate")) : null;
        return {
          title,
          date:
            dt && !Number.isNaN(dt.getTime())
              ? dt.toISOString().slice(0, 10)
              : "",
          url: tag("link"),
          source,
        };
      });
    } catch {
      return [];
    }
  }

  async function fetchVicPublicIdeas(): Promise<
    Array<{
      title: string;
      ticker: string;
      author: string;
      date: string;
      url: string;
    }>
  > {
    try {
      const res = await fetch(
        `https://www.valueinvestorsclub.com/search/${encodeURIComponent(upper)}`,
        {
          headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!res.ok) return [];
      const html = await res.text();
      // Slice only the exact Company/Ticker Ideas section (before Tags / Keywords Search)
      const cutIdx = html.indexOf("<h4>Tags</h4>");
      const section = cutIdx > 0 ? html.slice(0, cutIdx) : html.slice(0, 10000);

      const rowRegex =
        /<div[^>]*class="[^"]*vich1[^"]*"[^>]*>\s*<a[^>]*href="(\/idea\/[^"]+)"[^>]*>([^<]+)<\/a>\s*([^<]*)<\/div>\s*<div[^>]*class="[^"]*displayname1[^"]*"[^>]*>(?:<a[^>]*>)?([^<]+)(?:<\/a>)?<\/div>\s*<div[^>]*class="[^"]*col-sm-7[^"]*"[^>]*>([^<]+)<\/div>/gi;

      const out: Array<{
        title: string;
        ticker: string;
        author: string;
        date: string;
        url: string;
      }> = [];
      const seen = new Set<string>();

      for (const m of section.matchAll(rowRegex)) {
        const href = m[1].trim();
        const title = m[2]
          .replace(/&amp;/g, "&")
          .replace(/&#39;/g, "'")
          .trim();
        const foundTicker = m[3].trim().toUpperCase();
        const author = m[4].trim();
        const rawDate = m[5].trim(); // MM/DD/YYYY
        // Normalize MM/DD/YYYY -> YYYY-MM-DD
        let isoDate = rawDate;
        const dm = rawDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (dm) isoDate = `${dm[3]}-${dm[1]}-${dm[2]}`;

        // Only keep exact ticker match (e.g. avoid BBW matching Bath & Body Works BBWI)
        if (foundTicker && foundTicker !== upper) continue;
        const fullUrl = `https://www.valueinvestorsclub.com${href}`;
        if (seen.has(fullUrl)) continue;
        seen.add(fullUrl);
        out.push({
          title,
          ticker: foundTicker || upper,
          author,
          date: isoDate,
          url: fullUrl,
        });
      }
      return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
    } catch {
      return [];
    }
  }

  const [subArchives, globalRaw, edisonReports, brokerArticles, vicIdeas] =
    await Promise.all([
      Promise.all(activeSources.map((s) => fetchPublicationPosts(s))),
      searchGlobalSubstack(upper, companyName),
      fetchEdisonReports(),
      fetchBrokerResearchArticles(),
      fetchVicPublicIdeas(),
    ]);

  const myMatched: SubstackPostItem[] = [];
  const mySeenUrls = new Set<string>();
  for (const arr of subArchives) {
    for (const p of arr) {
      if (mySeenUrls.has(p.url)) continue;
      if (postMatchesTicker(p, upper, companyName)) {
        mySeenUrls.add(p.url);
        myMatched.push({ ...p, from_my_subscription: true });
      }
    }
  }
  myMatched.sort((a, b) => b.published_at.localeCompare(a.published_at));

  // Mark global posts that also belong to user's subscribed publications
  const globalPosts: SubstackPostItem[] = [];
  for (const p of globalRaw) {
    if (mySeenUrls.has(p.url)) continue;
    const host = p.publication_url
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?/, "");
    globalPosts.push({
      ...p,
      from_my_subscription: host ? mySubUrls.has(host) : false,
    });
  }

  // Curated full-report links (VIC blocks Google indexing via robots.txt, so link directly to VIC /ideas)
  const cleanCo = companyName
    .replace(/\b(Inc\.?|Corp\.?|Corporation|Ltd\.?|Holdings?|Group|Company|PLC)\b/gi, "")
    .trim();
  const xQuery = `$${upper} (Evercore OR "Morgan Stanley" OR Goldman OR JPMorgan OR Jefferies OR "initiation" OR "deep dive" OR report)`;
  const smallCapPdfQuery = `(site:edisongroup.com/research OR site:watertowerresearch.com OR site:scr.zacks.com OR site:channelchek.com) ("${upper}"${cleanCo ? ` OR "${cleanCo}"` : ""})`;

  const externalLinks = [
    {
      label: "Fidelity 무료 풀 PDF",
      badge: "로그인 필요 · CFRA/Argus/LSEG/Zacks",
      url: `https://digital.fidelity.com/prgw/digital/research/quote/dashboard/analyst-opinions?symbol=${encodeURIComponent(upper)}`,
    },
    {
      label: "Merrill Edge (BofA Research)",
      badge: "로그인 필요 · BofA 셀사이드/Morningstar",
      url: `https://olui2.fs.ml.com/Equity/Quote.aspx?Symbol=${encodeURIComponent(upper)}`,
    },
    {
      label: "Value Investors Club (VIC)",
      badge: `${upper} 검색 결과 바로 열기 (브라우저 로그인 시 최신글 포함)`,
      url: `https://www.valueinvestorsclub.com/search/${encodeURIComponent(upper)}`,
    },
    {
      label: "소형주 무료 풀 PDF 검색",
      badge: "Edison · WTR · Zacks SCR · Channelchek",
      url: `https://www.google.com/search?q=${encodeURIComponent(smallCapPdfQuery)}`,
    },
    {
      label: "X(트위터) 증권사 노트 검색",
      badge: "Evercore·GS·MS 공유 노트",
      url: `https://x.com/search?q=${encodeURIComponent(xQuery)}&f=live`,
    },
  ];

  return NextResponse.json({
    ticker: upper,
    handle,
    sync: syncInfo,
    sources,
    my_substack_posts: myMatched,
    global_substack_posts: globalPosts,
    vic_ideas: vicIdeas,
    vic_search_url: `https://www.valueinvestorsclub.com/search/${encodeURIComponent(upper)}`,
    edison_reports: edisonReports,
    broker_articles: brokerArticles,
    external_links: externalLinks,
  });
}
