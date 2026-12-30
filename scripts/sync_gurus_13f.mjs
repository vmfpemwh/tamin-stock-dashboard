#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

// Load .env.local
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing Supabase URL or Key");
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SERVICE_KEY);
const UA = process.env.SEC_USER_AGENT || "TaminStockOS fred@taminmarket.com";

const SEEDS = [
  { slug: "warren-buffett", name: "워렌 버핏 (Warren Buffett)", firm_name: "Berkshire Hathaway", cik: "0001067983", style_tag: "Value", bio: "경제적 해자와 장기 복리 가치투자의 대명사" },
  { slug: "bill-ackman", name: "빌 애크먼 (Bill Ackman)", firm_name: "Pershing Square Capital", cik: "0001336528", style_tag: "Concentrated", bio: "8~12개 우량 독점 기업에 초집중 투자하는 행동주의 펀드" },
  { slug: "terry-smith", name: "테리 스미스 (Terry Smith)", firm_name: "Fundsmith LLP", cik: "0001569205", style_tag: "GARP", bio: "높은 ROCE·단순한 사업 모델·장기 보유" },
  { slug: "li-lu", name: "리루 (Li Lu)", firm_name: "Himalaya Capital Management", cik: "0001709323", style_tag: "Concentrated", bio: "찰리 멍거의 유일한 외부 펀드 매니저, 극단적 집중 가치투자" },
  { slug: "dev-kantesaria", name: "데브 칸테사리아 (Dev Kantesaria)", firm_name: "Valley Forge Capital", cik: "0001697868", style_tag: "Concentrated", bio: "신용평가사·결제망 등 예측 가능한 고ROIC 복리 기업 집중 보유" },
  { slug: "chuck-akre", name: "척 아크레 (Chuck Akre)", firm_name: "Akre Capital Management", cik: "0001112520", style_tag: "GARP", bio: "세 발 의자(사업의 질·경영진·재투자 활주로) 컴파운더 전략" },
  { slug: "seth-klarman", name: "세스 클라만 (Seth Klarman)", firm_name: "Baupost Group", cik: "0001061768", style_tag: "Value", bio: "안전마진(Margin of Safety) 저자, 하방 경직성 중시" },
  { slug: "pat-dorsey", name: "팻 도시 (Pat Dorsey)", firm_name: "Dorsey Asset Management", cik: "0001657335", style_tag: "Concentrated", bio: "경제적 해자 저자, 소수 집중 투자" },
  { slug: "howard-marks", name: "하워드 막스 (Howard Marks)", firm_name: "Oaktree Capital Management", cik: "0000949509", style_tag: "Value", bio: "사이클과 리스크 관리 중심의 크레딧·가치투자 대가" },
  { slug: "david-tepper", name: "데이비드 테퍼 (David Tepper)", firm_name: "Appaloosa Management", cik: "0001656456", style_tag: "Value", bio: "역발상·저평가 대형주 및 특수상황 투자" },
  { slug: "stanley-druckenmiller", name: "스탠리 드러켄밀러 (Stanley Druckenmiller)", firm_name: "Duquesne Family Office", cik: "0001536411", style_tag: "Macro", bio: "매크로 사이클과 주도 성장 섹터를 결합한 전설적 트레이더" },
  { slug: "michael-burry", name: "마이클 버리 (Michael Burry)", firm_name: "Scion Asset Management", cik: "0001649339", style_tag: "Value", bio: "딥밸류 및 역발상 집중 베팅" },
  { slug: "mohnish-pabrai", name: "모니시 파브라이 (Mohnish Pabrai)", firm_name: "Dalal Street LLC", cik: "0001549575", style_tag: "Concentrated", bio: "단도 투자자 저자, 클로닝과 저위험 고수익 집중 투자" },
  { slug: "bill-gates", name: "빌 게이츠 재단 (Gates Foundation)", firm_name: "Gates Foundation Trust", cik: "0001166559", style_tag: "Value", bio: "마이클 라슨이 운용하는 장기 우량 산업·필수소비재 포트폴리오" },
  { slug: "francois-rochon", name: "프랑수아 로숑 (François Rochon)", firm_name: "Giverny Capital", cik: "0001641864", style_tag: "GARP", bio: "30년 장기 복리 트랙레코드의 퀄리티 가치투자" },
  { slug: "guy-spier", name: "가이 스피어 (Guy Spier)", firm_name: "Aquamarine Capital", cik: "0001568820", style_tag: "Value", bio: "체크리스트 기반 장기 가치투자" },
  { slug: "thomas-russo", name: "토마스 루소 (Thomas Russo)", firm_name: "Gardner Russo & Quinn", cik: "0000860643", style_tag: "Value", bio: "글로벌 소비재 브랜드의 장기 재투자 역량 중시" },
  { slug: "chase-coleman", name: "체이스 콜먼 (Chase Coleman)", firm_name: "Tiger Global Management", cik: "0001167483", style_tag: "Growth", bio: "글로벌 테크·소프트웨어 성장주 중심 헤지펀드" },
  { slug: "daniel-loeb", name: "다니엘 로엡 (Daniel Loeb)", firm_name: "Third Point LLC", cik: "0001040273", style_tag: "Activist", bio: "기업 구조조정 및 지배구조 개선 중심의 행동주의" },
  { slug: "christopher-bloomstran", name: "크리스토퍼 블룸스트란 (C. Bloomstran)", firm_name: "Semper Augustus", cik: "0001115373", style_tag: "Value", bio: "연례 주주서한으로 유명한 정통 펀더멘털 가치투자 펀드" },
];

const KNOWN_CUSIP = {
  "037833100": "AAPL", "594918104": "MSFT", "023135106": "AMZN", "02079K305": "GOOGL",
  "02079K107": "GOOG", "30303M102": "META", "67066G104": "NVDA", "88160R101": "TSLA",
  "084670702": "BRK-B", "084670108": "BRK-A", "025816109": "AXP", "060505104": "BAC",
  "191216100": "KO", "166764100": "CVX", "674599105": "OXY", "615369105": "MCO",
  "57636Q104": "MA", "92826C839": "V", "78409V104": "SPGI", "303250104": "FICO",
  "22160K105": "COST", "872540109": "TJX", "00724F101": "ADBE", "461202103": "INTU",
  "169656105": "CMG", "76131D103": "QSR", "43300A203": "HLT", "44267D107": "HHH",
  "126408103": "CSX", "136375102": "CNI", "94106L109": "WM", "149123101": "CAT",
  "244199105": "DE", "931142103": "WMT", "64110L106": "NFLX", "863667101": "SYK",
  "883556102": "TMO", "45168D104": "IDXX", "68389X105": "ORCL", "79466L302": "CRM",
  "81762P102": "NOW", "90353T100": "UBER", "009066101": "ABNB", "58733R102": "MELI",
  "09857L108": "BKNG", "22788C105": "CRWD", "874039100": "TSM", "01609W102": "BABA",
  "722304102": "PDD", "254687106": "DIS", "654106103": "NKE", "855244109": "SBUX",
  "580135101": "MCD", "718172109": "PM", "91324P102": "UNH", "532457108": "LLY",
  "478160104": "JNJ", "742718109": "PG", "46625H100": "JPM", "172967424": "C",
  "949746101": "WFC", "14040H105": "COF", "67103H107": "ORLY", "053332102": "AZO",
  "437076102": "HD", "548661107": "LOW", "500754106": "KHC", "23918K108": "DVA",
  "92343E102": "VRSN", "82968B103": "SIRI", "16119P108": "CHTR", "20030N101": "CMCSA",
  "03027X100": "AMT", "007903107": "AMD", "11135F101": "AVGO", "053015103": "ADP",
  "H1467J104": "CB", "G0403H108": "AON", "G1151C101": "ACN", "G5494J103": "LIN",
  "N07059210": "ASML", "670100205": "NVO", "69608A108": "PLTR", "82509L107": "SHOP",
  "70450Y103": "PYPL", "713448108": "PEP", "609207105": "MDLZ", "922475108": "VEEV",
  "670704105": "NVR", "526057104": "LEN", "23331A109": "DHI", "570535104": "MKL",
  "21871N101": "CPRT", "22160N109": "CSGP", "482480100": "KLAC", "512807108": "LRCX",
  "038222105": "AMAT", "303075105": "FDS", "55354G100": "MSCI", "294429105": "EFX",
  "92345Y106": "VRSK", "12504L109": "CBRE", "432833101": "HLT", "571903202": "MAR",
  "893641100": "TDG", "422806109": "HEI", "22266T109": "CPNG", "G6683N103": "NU",
  "31620M106": "FIS", "337738108": "FI", "12572Q105": "CME", "45866F104": "ICE",
  "743315103": "PGR", "717081103": "PFE", "58933Y105": "MRK", "235851102": "DHR",
  "002824100": "ABT", "46120E602": "ISRG", "92532F100": "VRTX", "194162103": "CL",
  "21036P108": "STZ", "172908105": "CTAS", "874054109": "TTWO", "25754A201": "DPZ",
  "109696104": "BURL", "778296103": "ROST", "550021109": "LULU", "90384S303": "ULTA",
  "776696106": "ROP", "595112103": "MU", "458140100": "INTC", "882508104": "TXN",
  "747525103": "QCOM", "040413106": "ANET", "040413205": "ANET", "45841N107": "IBKR",
  "808513105": "SCHW", "74144T108": "TROW", "09247X101": "BLK", "09290D101": "BLK",
  "38141G104": "GS", "617446448": "MS", "902973304": "USB", "29250N105": "ENB",
  "13645T100": "CP", "907818108": "UNP", "655844108": "NSC", "31428X106": "FDX",
  "911312106": "UPS", "369604301": "GE", "36828A101": "GEV", "36266G107": "GEHC",
  "539830109": "LMT", "75513E101": "RTX", "097023105": "BA", "438516106": "HON",
  "14448C104": "CARR", "68902V107": "OTIS", "21037T109": "CEG", "92840M102": "VST",
  "19260Q107": "COIN", "770700102": "HOOD", "833445109": "SNOW", "23804L103": "DDOG",
  "18915M107": "NET", "443573100": "HUBS", "98138H101": "WDAY", "697435105": "PANW",
  "34959E109": "FTNT", "88339J105": "TTD", "13321L108": "CCJ", "115236101": "BRO",
  "891027104": "TGLS", "71654V408": "PBR", "91912E105": "VALE", "056752108": "BIDU",
  "47215P106": "JD", "64110W102": "NTES", "81141R100": "SE", "518439104": "EL",
  "12008R107": "BLDR", "146869102": "CVNA", "143130102": "KMX", "002896207": "ANF",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decodeXml(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
}
function extractTag(block, tag) {
  const re = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tag}>`, "i");
  const m = block.match(re);
  return m ? decodeXml(m[1]) : "";
}
function normKey(name) {
  return name.toUpperCase().replace(/\b(INC|CORP|CORPORATION|CO|LTD|PLC|HOLDINGS|HLDGS|GROUP|CLASS|CL|NEW|COM|SHS|ADR|SPONSORED|THE|DEL|NV|SA|SE|AG)\b/g, "").replace(/[^A-Z0-9]/g, "").trim();
}

function parseInfoTable(xml, filedAt) {
  const blocks = xml.match(/<(?:[a-zA-Z0-9_]+:)?infoTable(?:\s[^>]*)?>[\s\S]*?<\/(?:[a-zA-Z0-9_]+:)?infoTable>/gi) || [];
  const byCusip = new Map();
  for (const b of blocks) {
    if (extractTag(b, "putCall")) continue;
    const cusip = extractTag(b, "cusip").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!cusip) continue;
    const issuerName = extractTag(b, "nameOfIssuer") || cusip;
    const valueNum = Number(extractTag(b, "value").replace(/,/g, ""));
    const shrsBlock = extractTag(b, "shrsOrPrnAmt") || b;
    const sharesNum = Number(extractTag(shrsBlock, "sshPrnamt").replace(/,/g, ""));
    if (extractTag(shrsBlock, "sshPrnamtType").toUpperCase() === "PRN") continue;
    if (!Number.isFinite(sharesNum) || sharesNum <= 0 || !Number.isFinite(valueNum) || valueNum <= 0) continue;
    const ex = byCusip.get(cusip);
    if (ex) { ex.shares += sharesNum; ex.valueRaw += valueNum; }
    else byCusip.set(cusip, { cusip, issuerName, shares: sharesNum, valueRaw: valueNum });
  }
  const rows = Array.from(byCusip.values());
  if (!rows.length) return [];
  const prices = rows.map((r) => r.valueRaw / r.shares).filter((p) => p > 0).sort((a, b) => a - b);
  const med = prices[Math.floor(prices.length / 2)] || 50;
  const mult = filedAt < "2023-01-03" || med < 1.5 ? 1000 : 1;
  return rows.map((r) => ({ cusip: r.cusip, issuerName: r.issuerName, shares: Math.round(r.shares), valueUsd: Math.round(r.valueRaw * mult) })).sort((a, b) => b.valueUsd - a.valueUsd);
}

async function fetchFiling(cik10, acc, filedAt, periodEnd) {
  const cikNum = String(Number(cik10));
  const accNoDash = acc.replace(/-/g, "");
  const r = await fetch(`https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/index.json`, { headers: { "User-Agent": UA } });
  if (!r.ok) return null;
  const j = await r.json();
  const xmls = (j.directory?.item || []).map((i) => i.name).filter((n) => n.toLowerCase().endsWith(".xml") && !n.toLowerCase().includes("primary_doc")).sort((a, b) => {
    const sc = (s) => (s.toLowerCase().includes("info") ? 0 : s.toLowerCase().includes("13f") ? 1 : 2);
    return sc(a) - sc(b);
  });
  for (const f of xmls.slice(0, 3)) {
    await sleep(140);
    const xr = await fetch(`https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${f}`, { headers: { "User-Agent": UA } });
    if (!xr.ok) continue;
    const txt = await xr.text();
    if (!/infoTable/i.test(txt)) continue;
    const holdings = parseInfoTable(txt, filedAt);
    if (holdings.length) {
      return { filedAt, periodEnd, holdings, totalValueUsd: holdings.reduce((s, h) => s + h.valueUsd, 0) };
    }
  }
  return null;
}

async function main() {
  console.log("Loading screener_universe for CUSIP/Name ticker resolution...");
  const { data: uRows } = await sb.from("screener_universe").select("ticker, name").limit(5000);
  const nameMap = new Map();
  for (const r of uRows || []) {
    const k = normKey(r.name || "");
    if (k.length >= 3 && !nameMap.has(k)) nameMap.set(k, r.ticker.toUpperCase());
  }

  console.log("Upserting 20 superinvestor seeds...");
  const { data: gurus, error: gErr } = await sb.from("gurus").upsert(SEEDS, { onConflict: "cik" }).select("*");
  if (gErr) {
    console.error("Upsert gurus error (might need service role key):", gErr.message);
    process.exit(1);
  }

  for (const g of gurus) {
    try {
      await sleep(160);
      const subRes = await fetch(`https://data.sec.gov/submissions/CIK${g.cik}.json`, { headers: { "User-Agent": UA } });
      if (!subRes.ok) { console.log(`SKIP ${g.slug}: HTTP ${subRes.status}`); continue; }
      const sub = await subRes.json();
      const rec = sub.filings?.recent;
      const seen = new Set();
      const targets = [];
      for (let i = 0; i < (rec?.form?.length || 0); i++) {
        if (rec.form[i] !== "13F-HR") continue;
        const pe = rec.reportDate?.[i] || rec.filingDate?.[i];
        if (!pe || seen.has(pe)) continue;
        seen.add(pe);
        targets.push({ acc: rec.accessionNumber[i], filedAt: rec.filingDate[i], periodEnd: pe });
        if (targets.length >= 2) break;
      }
      if (!targets.length) { console.log(`SKIP ${g.slug}: no 13F-HR`); continue; }

      const latest = await fetchFiling(g.cik, targets[0].acc, targets[0].filedAt, targets[0].periodEnd);
      if (!latest) { console.log(`SKIP ${g.slug}: XML parse empty`); continue; }
      const prev = targets[1] ? await fetchFiling(g.cik, targets[1].acc, targets[1].filedAt, targets[1].periodEnd) : null;

      const prevByCusip = new Map((prev?.holdings || []).map((h) => [h.cusip, h]));
      const top = latest.holdings.slice(0, 80);
      const latestSet = new Set(latest.holdings.map((h) => h.cusip));
      const sold = (prev?.holdings || []).slice(0, 40).filter((ph) => !latestSet.has(ph.cusip)).slice(0, 15);

      let newCount = 0;
      const rows = [];
      for (const h of top) {
        const p = prevByCusip.get(h.cusip);
        const prevSh = p?.shares || 0;
        let action = "HOLD";
        let chg = 0;
        if (!prev) { chg = null; }
        else if (prevSh === 0) { action = "NEW"; chg = 100; newCount++; }
        else {
          chg = Number((((h.shares - prevSh) / prevSh) * 100).toFixed(1));
          if (chg >= 1) action = "ADD";
          else if (chg <= -1) action = "TRIM";
        }
        const tk = KNOWN_CUSIP[h.cusip] || nameMap.get(normKey(h.issuerName)) || null;
        rows.push({
          guru_id: g.id,
          period_end: latest.periodEnd,
          filed_at: latest.filedAt,
          ticker: tk,
          cusip: h.cusip,
          issuer_name: h.issuerName,
          shares: h.shares,
          value_usd: h.valueUsd,
          portfolio_weight_pct: latest.totalValueUsd > 0 ? Number(((h.valueUsd / latest.totalValueUsd) * 100).toFixed(2)) : 0,
          prev_shares: prevSh,
          shares_change_pct: chg,
          action_type: action,
          est_avg_price: h.shares > 0 ? Number((h.valueUsd / h.shares).toFixed(2)) : null,
        });
      }
      for (const s of sold) {
        const tk = KNOWN_CUSIP[s.cusip] || nameMap.get(normKey(s.issuerName)) || null;
        rows.push({
          guru_id: g.id,
          period_end: latest.periodEnd,
          filed_at: latest.filedAt,
          ticker: tk,
          cusip: s.cusip,
          issuer_name: s.issuerName,
          shares: 0,
          value_usd: 0,
          portfolio_weight_pct: 0,
          prev_shares: s.shares,
          shares_change_pct: -100,
          action_type: "SOLD",
          est_avg_price: null,
        });
      }

      await sb.from("guru_holdings").delete().eq("guru_id", g.id);
      if (rows.length) await sb.from("guru_holdings").upsert(rows, { onConflict: "guru_id,period_end,cusip" });
      const top10W = Number(top.slice(0, 10).reduce((s, h) => s + (latest.totalValueUsd > 0 ? (h.valueUsd / latest.totalValueUsd) * 100 : 0), 0).toFixed(1));
      await sb.from("gurus").update({
        aum_usd: latest.totalValueUsd,
        holdings_count: latest.holdings.length,
        top10_weight_pct: top10W,
        new_positions_count: newCount,
        latest_period_end: latest.periodEnd,
        latest_filed_at: latest.filedAt,
        prev_period_end: prev?.periodEnd || null,
        updated_at: new Date().toISOString(),
      }).eq("id", g.id);

      console.log(`OK ${g.slug}: ${latest.periodEnd} (filed ${latest.filedAt}) | $${(latest.totalValueUsd / 1e9).toFixed(2)}B | ${latest.holdings.length} pos | ${newCount} NEW`);
    } catch (e) {
      console.log(`ERR ${g.slug}:`, e.message);
    }
  }
  console.log("ALL DONE!");
}

main();
