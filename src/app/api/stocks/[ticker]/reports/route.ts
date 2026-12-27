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

  // Fetch active subscribed Substack archives + Substack global deep-dive search in parallel
  const [subArchives, globalRaw] = await Promise.all([
    Promise.all(activeSources.map((s) => fetchPublicationPosts(s))),
    searchGlobalSubstack(upper, companyName),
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

  // Curated full-report links (no target-price noise; focused on reading full analytical write-ups & PDFs)
  const xQuery = `$${upper} (Evercore OR "Morgan Stanley" OR Goldman OR JPMorgan OR Jefferies OR "initiation" OR "deep dive" OR report)`;
  const externalLinks = [
    {
      label: "Fidelity 무료 풀 PDF",
      badge: "보유 계좌 · CFRA/Argus/LSEG/Zacks",
      url: `https://digital.fidelity.com/prgw/digital/research/quote/dashboard/analyst-opinions?symbol=${encodeURIComponent(upper)}`,
    },
    {
      label: "Merrill Edge (BofA Research)",
      badge: "BofA 셀사이드 · Morningstar",
      url: `https://olui2.fs.ml.com/Equity/Quote.aspx?Symbol=${encodeURIComponent(upper)}`,
    },
    {
      label: "Value Investors Club (VIC)",
      badge: "소형주 바이사이드 딥다이브",
      url: `https://www.valueinvestorsclub.com/ideas?search=${encodeURIComponent(upper)}`,
    },
    {
      label: "Water Tower Research",
      badge: "소형주 무료 풀 PDF",
      url: `https://www.watertowerresearch.com/?s=${encodeURIComponent(upper)}`,
    },
    {
      label: "Channelchek (Noble)",
      badge: "소형주·마이크로캡 무료 PDF",
      url: `https://www.channelchek.com/company-profile/${encodeURIComponent(upper)}`,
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
    external_links: externalLinks,
  });
}
