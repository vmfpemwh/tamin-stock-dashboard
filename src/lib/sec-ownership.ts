import { getSecCik, getSecUserAgent } from "@/lib/sec";

export interface RawInsiderTx {
  id: string; // accession + index
  accession: string;
  filingDate: string;
  date: string; // transactionDate YYYY-MM-DD
  filerName: string;
  filerRelation: string;
  code: string; // P, S, A, M, F, G, etc.
  acqDisp: "A" | "D" | "";
  action: "Buy" | "Sale" | "Grant" | "Other";
  is10b5One: boolean;
  shares: number;
  sharesBefore: number | null;
  sharesOwnedAfter: number | null;
  ownershipType: "Direct" | "Indirect" | "";
  ownershipNote: string;
  price: number | null;
  value: number;
  secUrl: string;
}

export interface SharesHistoryPoint {
  date: string; // YYYY-MM-DD
  sharesM: number; // split-adjusted millions
  rawSharesM: number;
}

export interface PricePoint {
  month: string; // YYYY-MM
  date: string;
  close: number;
}

export interface SplitEvent {
  date: string; // YYYY-MM-DD
  ratio: number; // numerator / denominator (e.g. 1/5 = 0.2 for 1:5 reverse split, 4 for 4:1 forward split)
}

export interface InstHistoryPoint {
  date: string; // YYYY-MM-DD
  pct: number;
  sharesM: number | null;
  source: string;
}

export interface BeneficialOwnerRow {
  filingId: string;
  name: string;
  personType: string; // IA, IC, HC, CO, IN, BK, BD, OO
  scheduleType: "13D" | "13G";
  formType: string;
  eventDate: string;
  filedDate: string;
  shares: number;
  pct: number;
  prevPct: number | null;
  sourceUrl: string;
}

export interface OwnershipCacheData {
  version: number;
  cik: string | null;
  updatedAt: string;
  totalForm4Available: number;
  parsedAccessions: string[];
  transactions: RawInsiderTx[];
  sharesHistory: SharesHistoryPoint[];
  instHistory: InstHistoryPoint[];
  beneficialOwners?: BeneficialOwnerRow[];
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function extractTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m
    ? decodeXmlEntities(m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
    : "";
}

function extractNestedValue(xml: string, outerTag: string): string {
  const m = xml.match(
    new RegExp(`<${outerTag}[^>]*>([\\s\\S]*?)<\\/${outerTag}>`, "i")
  );
  if (!m) return "";
  const inner = m[1];
  const val = inner.match(/<value[^>]*>([\s\S]*?)<\/value>/i);
  if (val) return decodeXmlEntities(val[1]);
  return decodeXmlEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

function classifySecCode(
  code: string,
  acqDisp: string
): "Buy" | "Sale" | "Grant" | "Other" {
  const c = code.toUpperCase();
  if (c === "P") return "Buy";
  if (c === "S") return "Sale";
  if (c === "A" || c === "M") return "Grant";
  if (acqDisp === "A" && c === "J") return "Other";
  return "Other";
}

export function parseForm4Xml(
  xml: string,
  accession: string,
  filingDate: string,
  secUrl: string
): RawInsiderTx[] {
  const filerName = extractTag(xml, "rptOwnerName") || "Unknown Insider";
  const officerTitle = extractTag(xml, "officerTitle");
  const isDirector = /^(1|true)$/i.test(extractTag(xml, "isDirector"));
  const isOfficer = /^(1|true)$/i.test(extractTag(xml, "isOfficer"));
  const isTenPct = /^(1|true)$/i.test(extractTag(xml, "isTenPercentOwner"));

  const relationParts: string[] = [];
  if (officerTitle) relationParts.push(officerTitle);
  else if (isOfficer) relationParts.push("Officer");
  if (isDirector && !officerTitle.toLowerCase().includes("director")) {
    relationParts.push("Director");
  }
  if (isTenPct) relationParts.push("10% Owner");
  const filerRelation = relationParts.join(" · ") || "Insider";

  // Check Rule 10b5-1 flag (2023+ schema uses <aff10b5One>; earlier filings mention 10b5-1 in footnotes)
  const aff10b5Raw = extractTag(xml, "aff10b5One");
  const hasAffTag = /<aff10b5One>/i.test(xml);
  const docIs10b5One = hasAffTag
    ? /^(1|true)$/i.test(aff10b5Raw)
    : /10b5-1/i.test(xml);

  const results: RawInsiderTx[] = [];
  const txRegex =
    /<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = txRegex.exec(xml)) !== null) {
    const block = match[1];
    const txDate = extractNestedValue(block, "transactionDate") || filingDate;
    const code = extractTag(block, "transactionCode").toUpperCase();
    const rawAcqDisp = extractNestedValue(
      block,
      "transactionAcquiredDisposedCode"
    ).toUpperCase();
    const acqDisp: "A" | "D" | "" =
      rawAcqDisp === "A" ? "A" : rawAcqDisp === "D" ? "D" : "";

    const sharesStr = extractNestedValue(block, "transactionShares").replace(
      /,/g,
      ""
    );
    const priceStr = extractNestedValue(
      block,
      "transactionPricePerShare"
    ).replace(/,/g, "");
    const postSharesStr = extractNestedValue(
      block,
      "sharesOwnedFollowingTransaction"
    ).replace(/,/g, "");

    const directIndirectRaw = extractNestedValue(
      block,
      "directOrIndirectOwnership"
    ).toUpperCase();
    const ownershipType: "Direct" | "Indirect" | "" =
      directIndirectRaw === "D"
        ? "Direct"
        : directIndirectRaw === "I"
        ? "Indirect"
        : "";
    const ownershipNote = extractNestedValue(block, "natureOfOwnership");

    const shares = Number.parseFloat(sharesStr);
    const price = Number.parseFloat(priceStr);
    const postSharesParsed = Number.parseFloat(postSharesStr);

    if (!Number.isFinite(shares) || shares <= 0) continue;
    if (!code) continue;

    const validPrice = Number.isFinite(price) && price > 0 ? price : null;
    const action = classifySecCode(code, acqDisp);
    const sharesRounded = Math.round(shares);

    const sharesOwnedAfter =
      Number.isFinite(postSharesParsed) && postSharesParsed >= 0
        ? Math.round(postSharesParsed)
        : null;

    let sharesBefore: number | null = null;
    if (sharesOwnedAfter != null) {
      if (acqDisp === "D" || action === "Sale") {
        sharesBefore = sharesOwnedAfter + sharesRounded;
      } else if (acqDisp === "A" || action === "Buy" || action === "Grant") {
        sharesBefore = Math.max(0, sharesOwnedAfter - sharesRounded);
      }
    }

    results.push({
      id: `${accession}-${idx++}`,
      accession,
      filingDate,
      date: txDate.slice(0, 10),
      filerName,
      filerRelation,
      code,
      acqDisp,
      action,
      is10b5One: docIs10b5One,
      shares: sharesRounded,
      sharesBefore,
      sharesOwnedAfter,
      ownershipType,
      ownershipNote,
      price: validPrice ? Number(validPrice.toFixed(4)) : null,
      value: validPrice ? Math.round(shares * validPrice) : 0,
      secUrl,
    });
  }

  return results;
}

interface SecForm4Listing {
  filingDate: string;
  accession: string;
  xmlUrl: string;
  secHtmlUrl: string;
}

export async function listSecForm4Filings(
  cik: string,
  includeArchive = false
): Promise<{ filings: SecForm4Listing[]; totalCount: number }> {
  const ua = getSecUserAgent();
  const res = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, {
    headers: { "User-Agent": ua },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) return { filings: [], totalCount: 0 };

  const sub = (await res.json()) as {
    filings?: {
      recent?: {
        form?: string[];
        filingDate?: string[];
        accessionNumber?: string[];
        primaryDocument?: string[];
      };
      files?: Array<{ name?: string }>;
    };
  };

  const cikNum = Number.parseInt(cik, 10);
  const listings: SecForm4Listing[] = [];

  const collectFrom = (block?: {
    form?: string[];
    filingDate?: string[];
    accessionNumber?: string[];
    primaryDocument?: string[];
  }) => {
    if (!block?.form) return;
    const n = block.form.length;
    for (let i = 0; i < n; i++) {
      const form = block.form[i];
      if (form !== "4" && form !== "4/A") continue;
      const accession = block.accessionNumber?.[i] || "";
      const filingDate = block.filingDate?.[i] || "";
      const primaryDoc = block.primaryDocument?.[i] || "";
      if (!accession || !primaryDoc) continue;
      const fileName = primaryDoc.split("/").pop() || "";
      if (!fileName.toLowerCase().endsWith(".xml")) continue;
      const accNoDash = accession.replace(/-/g, "");
      listings.push({
        filingDate,
        accession,
        xmlUrl: `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${fileName}`,
        secHtmlUrl: `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${primaryDoc}`,
      });
    }
  };

  collectFrom(sub.filings?.recent);

  if (includeArchive && Array.isArray(sub.filings?.files)) {
    for (const f of sub.filings.files.slice(0, 2)) {
      if (!f.name) continue;
      try {
        const archRes = await fetch(
          `https://data.sec.gov/submissions/${f.name}`,
          {
            headers: { "User-Agent": ua },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (archRes.ok) {
          const archData = await archRes.json();
          collectFrom(archData);
        }
      } catch {
        // ignore archive fetch failure
      }
    }
  }

  return { filings: listings, totalCount: listings.length };
}

export async function fetchForm4Batch(
  filings: SecForm4Listing[],
  existingAccessions: Set<string>,
  maxToFetch: number
): Promise<{ newTxs: RawInsiderTx[]; fetchedAccessions: string[] }> {
  const ua = getSecUserAgent();
  const toFetch = filings
    .filter((f) => !existingAccessions.has(f.accession))
    .slice(0, maxToFetch);

  const newTxs: RawInsiderTx[] = [];
  const fetchedAccessions: string[] = [];

  const batchSize = 6;
  for (let i = 0; i < toFetch.length; i += batchSize) {
    const batch = toFetch.slice(i, i + batchSize);
    const t0 = Date.now();
    const results = await Promise.allSettled(
      batch.map(async (item) => {
        const r = await fetch(item.xmlUrl, {
          headers: { "User-Agent": ua },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) return { accession: item.accession, txs: [] as RawInsiderTx[] };
        const xml = await r.text();
        return {
          accession: item.accession,
          txs: parseForm4Xml(xml, item.accession, item.filingDate, item.secHtmlUrl),
        };
      })
    );

    for (const res of results) {
      if (res.status === "fulfilled") {
        fetchedAccessions.push(res.value.accession);
        newTxs.push(...res.value.txs);
      }
    }

    const elapsed = Date.now() - t0;
    if (i + batchSize < toFetch.length && elapsed < 700) {
      await new Promise((resolve) => setTimeout(resolve, 700 - elapsed));
    }
  }

  return { newTxs, fetchedAccessions };
}

export async function fetchSecSharesOutstandingHistory(
  cik: string,
  splits: SplitEvent[]
): Promise<SharesHistoryPoint[]> {
  const ua = getSecUserAgent();
  const res = await fetch(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
    {
      headers: { "User-Agent": ua },
      signal: AbortSignal.timeout(12000),
    }
  );
  if (!res.ok) return [];

  const data = (await res.json()) as {
    facts?: {
      dei?: {
        EntityCommonStockSharesOutstanding?: {
          units?: {
            shares?: Array<{
              end?: string;
              val?: number;
              filed?: string;
              form?: string;
            }>;
          };
        };
      };
      "us-gaap"?: {
        CommonStockSharesOutstanding?: {
          units?: {
            shares?: Array<{
              end?: string;
              val?: number;
              filed?: string;
              form?: string;
            }>;
          };
        };
        WeightedAverageNumberOfDilutedSharesOutstanding?: {
          units?: {
            shares?: Array<{
              end?: string;
              val?: number;
              filed?: string;
              form?: string;
            }>;
          };
        };
      };
    };
  };

  const dei =
    data.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  const gaap =
    data.facts?.["us-gaap"]?.CommonStockSharesOutstanding?.units?.shares ?? [];
  const rawList =
    dei.length >= 8
      ? [...dei, ...gaap]
      : [
          ...dei,
          ...gaap,
          ...(data.facts?.["us-gaap"]
            ?.WeightedAverageNumberOfDilutedSharesOutstanding?.units?.shares ??
            []),
        ];

  const byMonth = new Map<
    string,
    { date: string; val: number; filed: string }
  >();
  for (const item of rawList) {
    if (!item.end || typeof item.val !== "number" || item.val <= 0) continue;
    const ym = item.end.slice(0, 7);
    const filed = item.filed || item.end;
    const prev = byMonth.get(ym);
    if (!prev || filed >= prev.filed) {
      byMonth.set(ym, { date: item.end.slice(0, 10), val: item.val, filed });
    }
  }

  const sorted = Array.from(byMonth.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return sorted.map((p) => {
    let factor = 1;
    for (const sp of splits) {
      if (p.filed < sp.date && sp.ratio > 0) {
        factor *= sp.ratio;
      }
    }
    const adjVal = p.val * factor;
    return {
      date: p.date,
      sharesM: Number((adjVal / 1e6).toFixed(3)),
      rawSharesM: Number((p.val / 1e6).toFixed(3)),
    };
  });
}

export async function fetch3SpreadInstitutionalHistory(
  ticker: string,
  sharesHistory: SharesHistoryPoint[],
  splits: SplitEvent[]
): Promise<InstHistoryPoint[]> {
  const apiKey = process.env.THREESPREAD_API_KEY?.trim();
  if (!apiKey) return [];

  try {
    // Step 1: Discover all current & historical 9-char CUSIPs for this ticker via SC 13D/13G beneficial-ownership
    const boRes = await fetch(
      `https://api.3spread.com/v1/beneficial-ownership?ticker=${encodeURIComponent(
        ticker.toUpperCase()
      )}&limit=100`,
      {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(10000),
      }
    );
    const cusipSet = new Set<string>();
    if (boRes.ok) {
      const boJson = (await boRes.json()) as {
        data?: Array<{ issuer_cusip?: string }>;
      };
      for (const row of boJson.data ?? []) {
        const clean = String(row.issuer_cusip ?? "")
          .replace(/[^A-Z0-9]/gi, "")
          .toUpperCase();
        if (clean.length === 9) cusipSet.add(clean);
      }
    }

    const cusips = Array.from(cusipSet).slice(0, 3);
    if (cusips.length === 0) return [];

    // Step 2: Build target quarter-end dates going back 8 years (32 quarters)
    const now = new Date();
    const currentYear = now.getFullYear();
    const quarterRanges: Array<{ start: string; end: string }> = [];
    const qDefs = [
      { start: "03-01", end: "03-31" },
      { start: "06-01", end: "06-30" },
      { start: "09-01", end: "09-30" },
      { start: "12-01", end: "12-31" },
    ];
    const todayStr = now.toISOString().slice(0, 10);
    for (let y = currentYear; y >= currentYear - 8; y--) {
      for (let qi = qDefs.length - 1; qi >= 0; qi--) {
        const end = `${y}-${qDefs[qi].end}`;
        if (end > todayStr) continue;
        quarterRanges.push({ start: `${y}-${qDefs[qi].start}`, end });
      }
    }

    // Track per-quarter -> per-manager -> per-filing_id summed shares (dedupes 13F-HR/A amendments)
    const byQuarter = new Map<string, Map<string, Map<string, number>>>();

    const addRows = (rows: Array<Record<string, unknown>>) => {
      for (const r of rows) {
        const qDate = String(r.period_of_report ?? "").slice(0, 10);
        if (!qDate) continue;
        const amtType = String(r.ssh_prnamt_type ?? "SH").toUpperCase();
        if (amtType && amtType !== "SH") continue;
        if (r.put_call) continue;

        const sh = Number.parseFloat(String(r.ssh_prnamt ?? "0"));
        if (!Number.isFinite(sh) || sh <= 0) continue;

        const mgr = String(r.filing_manager_cik ?? r.filing_manager_name ?? "");
        const filingId = String(r.filing_id ?? "0");
        if (!mgr) continue;

        let qMap = byQuarter.get(qDate);
        if (!qMap) {
          qMap = new Map();
          byQuarter.set(qDate, qMap);
        }
        let fMap = qMap.get(mgr);
        if (!fMap) {
          fMap = new Map();
          qMap.set(mgr, fMap);
        }
        fMap.set(filingId, (fMap.get(filingId) ?? 0) + sh);
      }
    };

    // Step 3: For each CUSIP, probe page 1 (limit=500).
    // If small/mid cap (multiple quarters fit in 500 rows), paginate linearly (fast & complete).
    // If large/mega cap (500 rows are all 1 quarter), query quarterly windows in parallel sorted by value desc.
    for (const cusip of cusips) {
      const probeRes = await fetch(
        `https://api.3spread.com/v1/institutional-holdings/holdings?cusip=${encodeURIComponent(
          cusip
        )}&limit=500&offset=0`,
        {
          headers: { apikey: apiKey },
          signal: AbortSignal.timeout(10000),
        }
      );
      if (!probeRes.ok) continue;
      const probeJson = (await probeRes.json()) as {
        data?: Array<Record<string, unknown>>;
        has_more?: boolean;
      };
      const probeRows = Array.isArray(probeJson.data) ? probeJson.data : [];
      if (probeRows.length === 0) continue;

      addRows(probeRows);

      const distinctProbeQuarters = new Set(
        probeRows.map((r) => String(r.period_of_report ?? "").slice(0, 10))
      );

      if (!probeJson.has_more) continue;

      if (distinctProbeQuarters.size >= 2) {
        // Small/mid cap: paginate up to 16 more pages (8,500 rows total) in batches of 4
        let nextOffset = 500;
        let done = false;
        while (!done && nextOffset <= 8000) {
          const offsets = [
            nextOffset,
            nextOffset + 500,
            nextOffset + 1000,
            nextOffset + 1500,
          ].filter((o) => o <= 8000);
          const batch = await Promise.allSettled(
            offsets.map(async (off) => {
              const r = await fetch(
                `https://api.3spread.com/v1/institutional-holdings/holdings?cusip=${encodeURIComponent(
                  cusip
                )}&limit=500&offset=${off}`,
                {
                  headers: { apikey: apiKey },
                  signal: AbortSignal.timeout(10000),
                }
              );
              if (!r.ok) return { data: [] as Array<Record<string, unknown>>, has_more: false };
              return (await r.json()) as {
                data?: Array<Record<string, unknown>>;
                has_more?: boolean;
              };
            })
          );
          for (const res of batch) {
            if (res.status === "fulfilled") {
              const rows = Array.isArray(res.value.data) ? res.value.data : [];
              addRows(rows);
              if (!res.value.has_more || rows.length < 500) {
                done = true;
              }
            }
          }
          nextOffset += 2000;
        }
      } else {
        // Mid/Large cap (>500 rows in a single quarter): query each quarter sorted by value desc (top 1000 rows per quarter = >98% of shares)
        const batchSize = 6;
        for (let i = 0; i < quarterRanges.length; i += batchSize) {
          const slice = quarterRanges.slice(i, i + batchSize);
          await Promise.allSettled(
            slice.map(async (q) => {
              const r1 = await fetch(
                `https://api.3spread.com/v1/institutional-holdings/holdings?cusip=${encodeURIComponent(
                  cusip
                )}&period_start=${q.start}&period_end=${q.end}&sort=value&order=desc&limit=500&offset=0`,
                {
                  headers: { apikey: apiKey },
                  signal: AbortSignal.timeout(10000),
                }
              );
              if (!r1.ok) return;
              const j1 = (await r1.json()) as {
                data?: Array<Record<string, unknown>>;
                has_more?: boolean;
              };
              const d1 = Array.isArray(j1.data) ? j1.data : [];
              addRows(d1);
              if (j1.has_more) {
                const r2 = await fetch(
                  `https://api.3spread.com/v1/institutional-holdings/holdings?cusip=${encodeURIComponent(
                    cusip
                  )}&period_start=${q.start}&period_end=${q.end}&sort=value&order=desc&limit=500&offset=500`,
                  {
                    headers: { apikey: apiKey },
                    signal: AbortSignal.timeout(10000),
                  }
                );
                if (r2.ok) {
                  const j2 = (await r2.json()) as {
                    data?: Array<Record<string, unknown>>;
                  };
                  addRows(Array.isArray(j2.data) ? j2.data : []);
                }
              }
            })
          );
        }
      }
    }

    if (byQuarter.size === 0) return [];

    // Match each 13F quarter to nearest SEC Shares Outstanding point
    const findSharesForDate = (date: string): number | null => {
      if (sharesHistory.length === 0) return null;
      let best = sharesHistory[0];
      let bestDiff = Math.abs(
        new Date(date).getTime() - new Date(best.date).getTime()
      );
      for (const s of sharesHistory) {
        const diff = Math.abs(
          new Date(date).getTime() - new Date(s.date).getTime()
        );
        if (diff < bestDiff) {
          bestDiff = diff;
          best = s;
        }
      }
      return best.sharesM;
    };

    const points: InstHistoryPoint[] = [];
    for (const [date, managers] of Array.from(byQuarter.entries()).sort(
      (a, b) => a[0].localeCompare(b[0])
    )) {
      let totalRawShares = 0;
      for (const fMap of managers.values()) {
        // Pick latest filing_id for each manager in that quarter (handles 13F-HR/A amendments)
        const latest = Array.from(fMap.entries()).sort((a, b) =>
          b[0].localeCompare(a[0])
        )[0];
        if (latest) totalRawShares += latest[1];
      }

      let factor = 1;
      for (const sp of splits) {
        if (date < sp.date && sp.ratio > 0) factor *= sp.ratio;
      }
      const adjSharesM = (totalRawShares * factor) / 1e6;
      const totalOutM = findSharesForDate(date);
      if (!totalOutM || totalOutM <= 0) continue;

      const pct = Number(((adjSharesM / totalOutM) * 100).toFixed(2));
      // Filter obvious incomplete/corrupt edge quarters (> 180% or < 0.1%)
      if (pct <= 0 || pct > 180) continue;

      points.push({
        date,
        pct,
        sharesM: Number(adjSharesM.toFixed(3)),
        source: "3Spread SEC 13F",
      });
    }

    return points;
  } catch {
    return [];
  }
}

function normalizeOwnerName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(llc|inc|lp|llp|ltd|corp|corporation|company|co|management|capital|investments|investment|partners|advisors|advisers|associates|group|holdings|trust|fund|the)\b/g, "")
    .replace(/[^a-z]/g, "")
    .slice(0, 24);
}

export async function fetch3SpreadBeneficialOwners(
  ticker: string
): Promise<BeneficialOwnerRow[]> {
  const apiKey = process.env.THREESPREAD_API_KEY?.trim();
  if (!apiKey) return [];

  try {
    const listRes = await fetch(
      `https://api.3spread.com/v1/beneficial-ownership?ticker=${encodeURIComponent(
        ticker.toUpperCase()
      )}&limit=24`,
      {
        headers: { apikey: apiKey },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!listRes.ok) return [];
    const listJson = (await listRes.json()) as {
      data?: Array<{
        filing_id?: string;
        form_type?: string;
        schedule_type?: string;
        event_date?: string;
        period_of_report?: string;
        accepted_time?: string;
        source_url?: string;
      }>;
    };
    const filings = (listJson.data ?? []).filter((f) => Boolean(f.filing_id));
    if (filings.length === 0) return [];

    // Fetch filing details in batches of 6
    const parsed: BeneficialOwnerRow[] = [];
    const batchSize = 6;
    for (let i = 0; i < filings.length; i += batchSize) {
      const batch = filings.slice(i, i + batchSize);
      const resList = await Promise.allSettled(
        batch.map(async (f) => {
          const r = await fetch(
            `https://api.3spread.com/v1/beneficial-ownership/${encodeURIComponent(
              f.filing_id!
            )}`,
            {
              headers: { apikey: apiKey },
              signal: AbortSignal.timeout(8000),
            }
          );
          if (!r.ok) return null;
          const det = (await r.json()) as {
            reporting_persons?: Array<{
              names?: string;
              reporting_person_type?: string;
              aggregate_amount?: string | number | null;
              percent_of_class?: string | number | null;
            }>;
          };
          const persons = Array.isArray(det.reporting_persons)
            ? det.reporting_persons
            : [];
          if (persons.length === 0) return null;

          // Pick lead reporting person (highest aggregate_amount / percent_of_class)
          let lead = persons[0];
          let bestScore = -1;
          for (const p of persons) {
            const pctVal = Number.parseFloat(String(p.percent_of_class ?? "0"));
            const amtVal = Number.parseFloat(String(p.aggregate_amount ?? "0"));
            const score =
              (Number.isFinite(pctVal) ? pctVal * 1e6 : 0) +
              (Number.isFinite(amtVal) ? amtVal : 0);
            if (score > bestScore && p.names) {
              bestScore = score;
              lead = p;
            }
          }

          const name = String(lead.names ?? "").trim();
          const shares = Math.round(
            Number.parseFloat(String(lead.aggregate_amount ?? "0")) || 0
          );
          const pct = Number(
            (Number.parseFloat(String(lead.percent_of_class ?? "0")) || 0).toFixed(2)
          );
          if (!name || (shares <= 0 && pct <= 0)) return null;

          const formType = String(f.form_type ?? "SC 13G").trim();
          const sched: "13D" | "13G" =
            String(f.schedule_type ?? "").toUpperCase().includes("13D") ||
            formType.toUpperCase().includes("13D")
              ? "13D"
              : "13G";

          return {
            filingId: f.filing_id!,
            name,
            personType: String(lead.reporting_person_type ?? "").trim().toUpperCase(),
            scheduleType: sched,
            formType,
            eventDate: String(f.event_date ?? f.period_of_report ?? "").slice(0, 10),
            filedDate: String(f.accepted_time ?? "").slice(0, 10),
            shares,
            pct,
            prevPct: null,
            sourceUrl: String(f.source_url ?? ""),
          } as BeneficialOwnerRow;
        })
      );

      for (const item of resList) {
        if (item.status === "fulfilled" && item.value) {
          parsed.push(item.value);
        }
      }
    }

    // Deduplicate by normalized owner name (keep latest filing + attach previous filing's pct)
    parsed.sort((a, b) =>
      (b.filedDate || b.eventDate).localeCompare(a.filedDate || a.eventDate)
    );
    const byOwner = new Map<string, BeneficialOwnerRow>();
    for (const row of parsed) {
      const key = normalizeOwnerName(row.name) || row.name.toLowerCase();
      const existing = byOwner.get(key);
      if (!existing) {
        byOwner.set(key, { ...row });
      } else if (existing.prevPct == null && existing.filingId !== row.filingId) {
        existing.prevPct = row.pct;
      }
    }

    // Sort: active >= 5% holders first (pct desc), then recent < 5% reductions (filedDate desc)
    return Array.from(byOwner.values()).sort((a, b) => {
      const aActive = a.pct >= 5 ? 1 : 0;
      const bActive = b.pct >= 5 ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      if (aActive === 1) return b.pct - a.pct;
      return (b.filedDate || b.eventDate).localeCompare(a.filedDate || a.eventDate);
    });
  } catch {
    return [];
  }
}

export async function fetchYahooPriceAndSplits(ticker: string): Promise<{
  monthlyPrices: PricePoint[];
  latestPrice: number | null;
  splits: SplitEvent[];
}> {
  try {
    const mod = await import("yahoo-finance2");
    const YahooFinance = mod.default as unknown as {
      new (opts?: Record<string, unknown>): {
        chart: (
          sym: string,
          opts: Record<string, unknown>
        ) => Promise<{
          meta?: { regularMarketPrice?: number };
          quotes?: Array<{
            date?: Date | string;
            close?: number | null;
            adjclose?: number | null;
          }>;
          events?: {
            splits?: Array<{
              date?: Date | string | number;
              numerator?: number;
              denominator?: number;
            }>;
          };
        }>;
      };
    };

    const yf =
      typeof YahooFinance === "function"
        ? new YahooFinance({ suppressNotices: ["yahooSurvey"] })
        : (YahooFinance as unknown as {
            chart: (
              sym: string,
              opts: Record<string, unknown>
            ) => Promise<Record<string, unknown>>;
          });

    const period1 = new Date();
    period1.setFullYear(period1.getFullYear() - 20);

    const chart = (await yf.chart(ticker, {
      period1: period1.toISOString().slice(0, 10),
      interval: "1mo",
      events: "splits",
    })) as {
      meta?: { regularMarketPrice?: number };
      quotes?: Array<{ date?: Date | string; close?: number | null }>;
      events?: {
        splits?: Array<{
          date?: Date | string | number;
          numerator?: number;
          denominator?: number;
        }>;
      };
    };

    const byMonth = new Map<string, PricePoint>();
    for (const q of chart.quotes ?? []) {
      if (!q.date || typeof q.close !== "number" || !Number.isFinite(q.close))
        continue;
      const dt = new Date(q.date);
      if (Number.isNaN(dt.getTime())) continue;
      const iso = dt.toISOString().slice(0, 10);
      const ym = iso.slice(0, 7);
      byMonth.set(ym, {
        month: ym,
        date: iso,
        close: Number(q.close.toFixed(2)),
      });
    }

    const monthlyPrices = Array.from(byMonth.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    const latestPrice =
      typeof chart.meta?.regularMarketPrice === "number" &&
      Number.isFinite(chart.meta.regularMarketPrice)
        ? Number(chart.meta.regularMarketPrice.toFixed(2))
        : monthlyPrices.length > 0
        ? monthlyPrices[monthlyPrices.length - 1].close
        : null;

    const splits: SplitEvent[] = [];
    for (const sp of chart.events?.splits ?? []) {
      if (!sp.date || !sp.numerator || !sp.denominator) continue;
      const dt =
        typeof sp.date === "number"
          ? new Date(sp.date > 1e12 ? sp.date : sp.date * 1000)
          : new Date(sp.date);
      if (Number.isNaN(dt.getTime())) continue;
      splits.push({
        date: dt.toISOString().slice(0, 10),
        ratio: sp.numerator / sp.denominator,
      });
    }

    return { monthlyPrices, latestPrice, splits };
  } catch {
    return { monthlyPrices: [], latestPrice: null, splits: [] };
  }
}

export async function lookupSecCikSafe(ticker: string): Promise<string | null> {
  try {
    return await getSecCik(ticker);
  } catch {
    return null;
  }
}
