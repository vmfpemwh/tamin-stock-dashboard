import { NextResponse } from "next/server";

export type SeekingAlphaRating =
  | "Strong Buy"
  | "Buy"
  | "Hold"
  | "Sell"
  | "Strong Sell"
  | null;

export interface SeekingAlphaArticle {
  id: string;
  title: string;
  author: string;
  published_at: string;
  url: string;
  kind: "analysis" | "transcript";
  rating: SeekingAlphaRating;
  comment_count: number | null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeEntities(m[1]) : "";
}

function mapSentimentToRating(
  rawType?: string,
  typeId?: number
): SeekingAlphaRating {
  const t = (rawType || "").toLowerCase().trim();
  if (t === "very_bullish") return "Strong Buy";
  if (t === "bullish") return "Buy";
  if (t === "neutral") return "Hold";
  if (t === "bearish") return "Sell";
  if (t === "very_bearish") return "Strong Sell";
  if (typeId === 1) return "Buy";
  if (typeId === 2) return "Hold";
  if (typeId === 3) return "Sell";
  if (typeId === 4) return "Strong Sell";
  if (typeId === 5 || typeId === 0) return "Strong Buy";
  return null;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const upper = ticker.trim().toUpperCase();

  try {
    const apiUrl = `https://seekingalpha.com/api/v3/symbols/${encodeURIComponent(
      upper
    )}/analysis?page[size]=25&include=author,sentiments,sentiments.primaryTickers`;
    const rssUrl = `https://seekingalpha.com/api/sa/combined/${encodeURIComponent(
      upper
    )}.xml`;

    const [v3Res, rssRes] = await Promise.all([
      fetch(apiUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      }).catch(() => null),
      fetch(rssUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
          Accept: "application/rss+xml, application/xml, text/xml, */*",
        },
        signal: AbortSignal.timeout(10000),
      }).catch(() => null),
    ]);

    const byArticleId = new Map<string, SeekingAlphaArticle>();

    // 1. Parse RSS first (provides transcripts + fallback author names)
    const rssAuthorById = new Map<string, string>();
    if (rssRes && rssRes.ok) {
      const xml = await rssRes.text();
      const rawItems = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(
        (m) => m[1]
      );
      for (const block of rawItems) {
        const guid = extractTag(block, "guid");
        const rawLink = extractTag(block, "link");
        const title = extractTag(block, "title");
        const author = extractTag(block, "sa:author_name") || "Seeking Alpha";
        const pubRaw = extractTag(block, "pubDate");

        const isArticle =
          guid.includes("Article:") || rawLink.includes("/article/");
        if (!isArticle || !title || !rawLink) continue;

        const cleanUrl = rawLink.split("?")[0];
        const idMatch =
          guid.match(/Article:(\d+)/) || cleanUrl.match(/\/article\/(\d+)/);
        const artId = idMatch ? idMatch[1] : cleanUrl;
        rssAuthorById.set(artId, author);

        const dt = pubRaw ? new Date(pubRaw) : null;
        const publishedAt =
          dt && !Number.isNaN(dt.getTime()) ? dt.toISOString() : "";

        const isTranscript =
          author.toLowerCase() === "sa transcripts" ||
          /earnings call transcript|earnings call presentation/i.test(title);

        byArticleId.set(artId, {
          id: artId,
          title,
          author,
          published_at: publishedAt,
          url: cleanUrl,
          kind: isTranscript ? "transcript" : "analysis",
          rating: null,
          comment_count: null,
        });
      }
    }

    // 2. Enrich / populate from v3 Analysis API (exact Strong Buy / Buy / Hold / Sell / Strong Sell + comments)
    if (v3Res && v3Res.ok) {
      const json = (await v3Res.json()) as {
        data?: Array<{
          id?: string;
          attributes?: {
            title?: string;
            publishOn?: string;
            commentCount?: number;
          };
          links?: { self?: string };
          relationships?: {
            author?: { data?: { id?: string } };
            sentiments?: { data?: Array<{ id?: string }> };
          };
        }>;
        included?: Array<{
          id?: string;
          type?: string;
          attributes?: Record<string, unknown>;
        }>;
      };

      const incMap = new Map<string, Record<string, unknown>>();
      for (const item of json.included ?? []) {
        if (item.type && item.id && item.attributes) {
          incMap.set(`${item.type}:${item.id}`, item.attributes);
        }
      }

      for (const d of json.data ?? []) {
        const artId = String(d.id || "");
        const title = String(d.attributes?.title || "").trim();
        if (!artId || !title) continue;

        const authId = d.relationships?.author?.data?.id;
        const authAttrs = authId ? incMap.get(`author:${authId}`) : undefined;
        const v3Author = String(
          authAttrs?.nick ??
            authAttrs?.name ??
            authAttrs?.authorName ??
            ""
        ).trim();

        // Pick primary ticker sentiment
        let rating: SeekingAlphaRating = null;
        for (const sRef of d.relationships?.sentiments?.data ?? []) {
          if (!sRef?.id) continue;
          const sAttrs = incMap.get(`sentiment:${sRef.id}`);
          if (!sAttrs) continue;
          const mapped = mapSentimentToRating(
            String(sAttrs.type ?? ""),
            typeof sAttrs.typeId === "number" ? sAttrs.typeId : undefined
          );
          if (mapped) {
            rating = mapped;
            break;
          }
        }

        const selfPath = d.links?.self || `/article/${artId}`;
        const url = selfPath.startsWith("http")
          ? selfPath
          : `https://seekingalpha.com${selfPath}`;

        const dt = d.attributes?.publishOn
          ? new Date(d.attributes.publishOn)
          : null;
        const publishedAt =
          dt && !Number.isNaN(dt.getTime()) ? dt.toISOString() : "";

        const prev = byArticleId.get(artId);
        byArticleId.set(artId, {
          id: artId,
          title,
          author:
            v3Author ||
            rssAuthorById.get(artId) ||
            prev?.author ||
            "Seeking Alpha Analyst",
          published_at: publishedAt || prev?.published_at || "",
          url,
          kind: "analysis",
          rating,
          comment_count:
            typeof d.attributes?.commentCount === "number"
              ? d.attributes.commentCount
              : null,
        });
      }
    }

    const items = Array.from(byArticleId.values()).sort((a, b) =>
      b.published_at.localeCompare(a.published_at)
    );

    return NextResponse.json({
      ticker: upper,
      items,
      symbol_url: `https://seekingalpha.com/symbol/${upper}/analysis`,
      source: "Seeking Alpha Analysis API + RSS (등급 · 필자 · 댓글 수)",
    });
  } catch (err) {
    return NextResponse.json({
      ticker: upper,
      items: [],
      symbol_url: `https://seekingalpha.com/symbol/${upper}/analysis`,
      source: "Seeking Alpha",
      error: err instanceof Error ? err.message : "Seeking Alpha 조회 실패",
    });
  }
}
