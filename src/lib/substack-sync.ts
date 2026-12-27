import type { SupabaseClient } from "@supabase/supabase-js";

export interface SubstackSource {
  id: string;
  name: string;
  base_url: string;
  subdomain: string | null;
  category: string;
  is_active: boolean;
  auto_discovered: boolean;
}

export interface SubstackPostItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  published_at: string;
  publication_name: string;
  publication_url: string;
  audience: "everyone" | "only_paid" | "unknown";
  from_my_subscription: boolean;
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";

// In-memory caches (30 min for publication archives, 60 min for profile sync)
const archiveCache = new Map<
  string,
  { ts: number; posts: Omit<SubstackPostItem, "from_my_subscription">[] }
>();
let lastProfileSyncTs = 0;

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export async function syncSubstackPublicProfile(
  sb: SupabaseClient,
  handle = "fredjou",
  force = false
): Promise<{
  checked: boolean;
  public_count: number;
  added: string[];
  handle: string;
}> {
  const cleanHandle = handle.replace(/^@/, "").trim() || "fredjou";
  if (!force && Date.now() - lastProfileSyncTs < 60 * 60 * 1000) {
    return { checked: false, public_count: 0, added: [], handle: cleanHandle };
  }

  try {
    const res = await fetch(
      `https://substack.com/api/v1/user/${encodeURIComponent(cleanHandle)}/public_profile`,
      {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) {
      return { checked: false, public_count: 0, added: [], handle: cleanHandle };
    }
    const json = (await res.json()) as {
      subscriptions?: Array<{
        publication?: {
          name?: string;
          subdomain?: string;
          custom_domain?: string | null;
        };
      }>;
    };

    const subs = Array.isArray(json.subscriptions) ? json.subscriptions : [];
    lastProfileSyncTs = Date.now();

    const { data: existingRows } = await sb
      .from("substack_sources")
      .select("base_url, subdomain");

    const existingUrls = new Set(
      (existingRows ?? []).map((r: { base_url: string }) =>
        r.base_url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "")
      )
    );
    const existingSubs = new Set(
      (existingRows ?? [])
        .map((r: { subdomain: string | null }) => r.subdomain?.toLowerCase())
        .filter(Boolean)
    );

    const added: string[] = [];
    for (const item of subs) {
      const pub = item.publication;
      if (!pub?.name) continue;
      const sub = pub.subdomain?.trim() || null;
      const baseUrl = pub.custom_domain
        ? normalizeBaseUrl(pub.custom_domain)
        : sub
        ? `https://${sub}.substack.com`
        : "";
      if (!baseUrl) continue;

      const normHost = baseUrl.toLowerCase().replace(/^https?:\/\/(www\.)?/, "");
      if (existingUrls.has(normHost) || (sub && existingSubs.has(sub.toLowerCase()))) {
        continue;
      }

      const { error } = await sb.from("substack_sources").insert({
        name: pub.name.trim(),
        base_url: baseUrl,
        subdomain: sub,
        category: "investing",
        is_active: true,
        auto_discovered: true,
      });
      if (!error) {
        added.push(pub.name.trim());
        existingUrls.add(normHost);
        if (sub) existingSubs.add(sub.toLowerCase());
      }
    }

    return {
      checked: true,
      public_count: subs.length,
      added,
      handle: cleanHandle,
    };
  } catch {
    return { checked: false, public_count: 0, added: [], handle: cleanHandle };
  }
}

function stripXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchPublicationPosts(
  source: Pick<SubstackSource, "name" | "base_url">
): Promise<Omit<SubstackPostItem, "from_my_subscription">[]> {
  const base = normalizeBaseUrl(source.base_url);
  const cached = archiveCache.get(base);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.posts;
  }

  let posts: Omit<SubstackPostItem, "from_my_subscription">[] = [];

  // Primary: Substack Archive JSON API (returns up to 35 recent posts with audience + body snippet)
  try {
    const res = await fetch(`${base}/api/v1/archive?sort=new&limit=35`, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = await res.json();
      const arr = Array.isArray(json)
        ? json
        : Array.isArray(json?.posts)
        ? json.posts
        : [];
      posts = arr
        .filter((p: Record<string, unknown>) => p && p.title && p.canonical_url)
        .map((p: Record<string, unknown>) => ({
          id: String(p.id ?? p.canonical_url),
          title: String(p.title ?? ""),
          subtitle: String(
            p.subtitle ?? p.description ?? p.truncated_body_text ?? ""
          ).slice(0, 260),
          url: String(p.canonical_url ?? ""),
          published_at: String(p.post_date ?? "").slice(0, 10),
          publication_name: source.name,
          publication_url: base,
          audience:
            p.audience === "everyone"
              ? "everyone"
              : p.audience === "only_paid"
              ? "only_paid"
              : "unknown",
        }));
    }
  } catch {
    // fallback to RSS below
  }

  // Fallback: standard Substack /feed RSS XML
  if (posts.length === 0) {
    try {
      const res = await fetch(`${base}/feed`, {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const xml = await res.text();
        const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
        posts = itemBlocks.slice(0, 25).map((block, idx) => {
          const getTag = (tag: string) => {
            const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
            return m ? stripXml(m[1]) : "";
          };
          const pubDate = getTag("pubDate");
          const dt = pubDate ? new Date(pubDate) : null;
          return {
            id: getTag("guid") || `${base}-${idx}`,
            title: getTag("title"),
            subtitle: getTag("description").slice(0, 260),
            url: getTag("link"),
            published_at:
              dt && !Number.isNaN(dt.getTime())
                ? dt.toISOString().slice(0, 10)
                : "",
            publication_name: source.name,
            publication_url: base,
            audience: "unknown" as const,
          };
        });
      }
    } catch {
      posts = [];
    }
  }

  archiveCache.set(base, { ts: Date.now(), posts });
  return posts;
}

function cleanCompanyKeywords(companyName: string): string[] {
  const cleaned = companyName
    .replace(
      /\b(Inc\.?|Corp\.?|Corporation|Ltd\.?|Limited|Holdings?|Group|Company|Co\.?|PLC|NV|SA|SE|Class\s+[A-Z]|Common\s+Stock)\b/gi,
      ""
    )
    .replace(/[,.()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const out: string[] = [];
  if (cleaned.length >= 4) out.push(cleaned);
  // Common brand aliases
  const lower = cleaned.toLowerCase();
  if (lower.includes("alphabet")) out.push("Google");
  if (lower.includes("meta platforms")) out.push("Meta");
  if (lower.includes("berkshire hathaway")) out.push("Berkshire");
  if (lower.includes("amazon")) out.push("Amazon");
  if (lower.includes("apple")) out.push("Apple");
  if (lower.includes("microsoft")) out.push("Microsoft");
  if (lower.includes("build-a-bear")) out.push("Build-A-Bear");
  return Array.from(new Set(out));
}

export function postMatchesTicker(
  post: { title: string; subtitle: string },
  ticker: string,
  companyName: string
): boolean {
  const text = `${post.title} ${post.subtitle}`;
  const upperT = ticker.toUpperCase();
  const escaped = upperT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // Always match explicit ticker notation ($TICKER, (TICKER), NYSE: TICKER, NASDAQ: TICKER)
  const explicitRe = new RegExp(
    `(\\$${escaped}\\b|\\(${escaped}\\)|(?:NYSE|NASDAQ|AMEX)\\s*:\\s*${escaped}\\b)`,
    "i"
  );
  if (explicitRe.test(text)) return true;

  // For >= 3-char tickers, match exact uppercase word boundary (e.g., GOOGL, BKTI, BBW, TSLA)
  if (upperT.length >= 3) {
    const wordRe = new RegExp(`\\b${escaped}\\b`);
    if (wordRe.test(text)) return true;
  }

  // Match company name keywords (case-insensitive word boundary)
  for (const kw of cleanCompanyKeywords(companyName)) {
    if (kw.length < 4) continue;
    const kwEsc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${kwEsc}\\b`, "i").test(text)) return true;
  }

  return false;
}

export async function searchGlobalSubstack(
  ticker: string,
  companyName: string
): Promise<SubstackPostItem[]> {
  const upper = ticker.toUpperCase();
  const queries = [upper];
  // For very short tickers (1-2 chars), search with company name instead to avoid noise
  if (upper.length <= 2 && companyName) {
    const kws = cleanCompanyKeywords(companyName);
    if (kws[0]) queries[0] = `${kws[0]} stock`;
  }

  const seen = new Set<string>();
  const out: SubstackPostItem[] = [];

  for (const q of queries) {
    try {
      const res = await fetch(
        `https://substack.com/api/v1/top/search?query=${encodeURIComponent(q)}`,
        {
          headers: { "User-Agent": UA },
          signal: AbortSignal.timeout(9000),
        }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        items?: Array<{
          type?: string;
          post?: {
            id?: string | number;
            title?: string;
            subtitle?: string;
            description?: string;
            truncated_body_text?: string;
            canonical_url?: string;
            post_date?: string;
            audience?: string;
          };
          publication?: {
            name?: string;
            subdomain?: string;
            custom_domain?: string | null;
          };
        }>;
      };

      for (const item of json.items ?? []) {
        if (item.type !== "post" || !item.post?.title || !item.post?.canonical_url) {
          continue;
        }
        const url = item.post.canonical_url;
        if (seen.has(url)) continue;
        seen.add(url);

        const pub = item.publication;
        const pubUrl = pub?.custom_domain
          ? normalizeBaseUrl(pub.custom_domain)
          : pub?.subdomain
          ? `https://${pub.subdomain}.substack.com`
          : "";

        out.push({
          id: String(item.post.id ?? url),
          title: item.post.title,
          subtitle: String(
            item.post.subtitle ??
              item.post.description ??
              item.post.truncated_body_text ??
              ""
          ).slice(0, 260),
          url,
          published_at: String(item.post.post_date ?? "").slice(0, 10),
          publication_name: pub?.name || "Substack",
          publication_url: pubUrl,
          audience:
            item.post.audience === "everyone"
              ? "everyone"
              : item.post.audience === "only_paid"
              ? "only_paid"
              : "unknown",
          from_my_subscription: false,
        });
      }
    } catch {
      // ignore transient error
    }
  }

  return out.sort((a, b) => b.published_at.localeCompare(a.published_at));
}
