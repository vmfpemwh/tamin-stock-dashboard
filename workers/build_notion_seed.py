#!/usr/bin/env python3
"""
Builds data/notion-seed.json from the exported Notion Stocks DB rows
and detailed stock research pages, applying cleanup rules:
- Technoglass missing ticker -> TGLS
- NIKE -> NKE
- Shyft Group / SHYF swapped fields -> ticker=SHYF, name=Shyft Group
- SQ -> XYZ (Block ticker change)
- Deduplicate YETI (merge higher priority / richer metadata)
"""

import json
import os
import re
from pathlib import Path
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

STEP_DIR = Path(
    "/Users/fredjou/.gemini/antigravity/brain/7b362465-3b2f-4f8b-b5aa-6d1069b2bd75/.system_generated/steps"
)

def clean_notion_markup(text: str) -> str:
    """Convert Notion-flavored XML tags inside fetched content to clean Markdown."""
    if not text:
        return ""
    m = re.search(r"<content>(.*)</content>", text, re.S)
    body = m.group(1) if m else text

    # Remove inline database placeholders
    body = re.sub(r"<database[^>]*>.*?</database>", "", body, flags=re.S)
    # Remove empty paragraphs and spans
    body = re.sub(r"<p\s*/>", "", body)
    body = re.sub(r"</?p>", "", body)
    body = re.sub(r"<span[^>]*>", "", body)
    body = re.sub(r"</span>", "", body)
    body = re.sub(r"</?ul>", "", body)
    body = re.sub(r"<li>\s*", "- ", body)
    body = re.sub(r"</li>", "", body)
    body = re.sub(r"<callout[^>]*>", "", body)
    body = re.sub(r"</callout>", "", body)

    # Convert toggles to markdown headings
    def replace_toggle_open(match):
        level = match.group(1)
        hashes = {"h1": "##", "h2": "###", "h3": "####"}.get(level, "###")
        return f"\n{hashes} "

    body = re.sub(r'<toggle\s+heading="(h[1-3])">\s*', replace_toggle_open, body)
    body = re.sub(r"</toggle>", "", body)

    # Convert child page links to markdown links
    body = re.sub(
        r'<page\s+url="([^"]+)">\s*(.*?)\s*</page>',
        r"- [\2](\1)",
        body,
        flags=re.S,
    )

    # Remove leading Research To-Do / Documents empty shells
    body = re.sub(r"##\s+Research To-Do\s*", "", body)
    body = re.sub(r"##\s+Documents\s*", "", body)
    # Collapse excessive newlines
    body = re.sub(r"\n{3,}", "\n\n", body)
    return body.strip()


def extract_questions_from_md(md: str) -> list[dict]:
    """Extract bullet items under Questions section."""
    questions = []
    m = re.search(r"(?:##|###)\s*Questions\s*\n(.*?)(?:\n---|\n##\s|$)", md, re.S)
    if not m:
        return questions
    block = m.group(1)
    current = None
    for line in block.splitlines():
        s = line.strip()
        if not s:
            continue
        if line.startswith("- "):
            if current:
                questions.append(current)
            current = {
                "question": s[2:].strip(),
                "status": "open",
                "latest_answer": "",
                "source_quarter": "",
            }
        elif current and s.startswith("- "):
            note = s[2:].strip()
            if "dodged" in note.lower():
                current["status"] = "dodged"
            current["latest_answer"] = (
                (current["latest_answer"] + "\n" + note).strip()
            )
    if current:
        questions.append(current)
    return questions


def load_step_json_text(step_num: int) -> str:
    p = STEP_DIR / str(step_num) / "output.txt"
    if not p.exists():
        return ""
    raw = json.loads(p.read_text(encoding="utf-8"))
    return raw.get("text", "")


# Detailed notes captured from inline tool outputs (TJX, META, TSLA, BKTI, TGLS)
INLINE_DETAILS = {
    "TJX": {
        "todos": [
            {"title": "drivers of merchandise margin", "is_done": False, "category": "Financials"},
            {"title": "retail & off-price retail industry research (margins, store sales, inventory turnover, vendor networks)", "is_done": False, "category": "Industry"},
            {"title": "Amazon clothing trend research", "is_done": False, "category": "Competition"},
            {"title": "relationship between retailer's inventory and TJX's sales or COGS", "is_done": False, "category": "Business"},
            {"title": "Responses during recession (2008 calls & results)", "is_done": False, "category": "History"},
            {"title": "Management compensation structure & insider/institutional ownership", "is_done": False, "category": "Management"},
        ],
        "questions": [
            {"question": "Expansion - further into US and internationally?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "How is purchasing impacted as full-price retailers reduce inventory levels with better predictability?", "status": "open", "latest_answer": "", "source_quarter": ""},
        ],
        "thesis_json": {
            "main_reasons": [
                "Amazon proof with treasure hunting shopping experience (20-60% below full-price retailers)",
                "Recession resilient as consumers trade down for bargains",
                "Moat: extensive opportunistic buying network (1,200 associates buying from 21,000+ vendors in 100 countries)",
            ],
            "short_thesis": [
                {
                    "bear_case": "Full-price retailers are managing inventory tighter with better data, reducing excess supply",
                    "rebuttal": "Fashion and seasonal SKU unpredictability remains structural; TJX keeps lean inventory to buy opportunistically across 21k+ vendors",
                }
            ],
            "trust": [
                "Treasure-hunt store experience hard to replicate online",
                "1,200+ buyers & 21,000+ vendor relationships create buying scale",
                "Lean inventory structure gives flexibility to load up cheap goods",
            ],
            "worry": [
                "Tighter inventory management at department stores reducing off-price supply",
                "Wage inflation pressuring SG&A (~20% of sales)",
                "Store saturation in mature US market",
            ],
            "watch": [
                "Merchandise margin (mark-on vs markdown trend)",
                "Comp-store sales growth & inventory turnover vs Ross / Burlington",
                "International expansion pace (TK Maxx in Europe, Australia)",
            ],
        },
        "notes_md": """## Business Overview
- Price at 20-60% below full price retailers with treasure hunt shopping experience and rapid inventory turnover.
- Cost Structure: ~70% Cost of Sales (buying costs, freight/diesel), ~20% SG&A (wage costs).
- Banners: TJ Maxx (jewelry/accessories), Marshalls (footwear/men's), Sierra (outdoor), TK Maxx (EU major off-price retailer).
- Opportunistic buying: 1,200 associates buying from over 21k vendors in 100 countries. Stay lean on inventory for buying flexibility.

## Competitive Landscape
- Direct competitors: Ross Stores, Burlington, Nordstrom Rack.
- Indirect competitors: department stores, wholesale clubs (Costco, Sam's), Amazon.

## Valuation Approach
- Estimate overall retail market growth -> off-price retail share -> TJX market share -> operating margin.
- Key check: Does off-price benefit more in expanding or contracting retail environments?""",
    },
    "META": {
        "todos": [
            {"title": "Annual Shareholder Meeting", "is_done": True, "category": "Governance"},
            {"title": "Research Meta AI competitiveness", "is_done": False, "category": "Product"},
            {"title": "Research Apple impact on ad revenue", "is_done": False, "category": "Competition"},
            {"title": "Compare engagement between Reels, TikTok, and YT Shorts", "is_done": False, "category": "Competition"},
            {"title": "Research monetization rate of IG Stories & Reels", "is_done": False, "category": "Business"},
        ],
        "questions": [
            {"question": "Can Android follow Apple ATT-like tracking restrictions?", "status": "open", "latest_answer": "Google signaled keeping existing tracking with substantial notice", "source_quarter": ""},
            {"question": "How much does EU Digital Markets Act (DMA) impact cross-service ad targeting?", "status": "open", "latest_answer": "", "source_quarter": ""},
        ],
        "thesis_json": {
            "main_reasons": [
                "Unmatched global social graph and advertiser ROI across Family of Apps",
                "AI recommendation engine improving engagement and ad conversion efficiency",
                "High operating leverage and strong FCF generation funding buybacks and AI infrastructure",
            ],
            "short_thesis": [
                {
                    "bear_case": "Short-form video competition (TikTok, YouTube Shorts) eroding time spent",
                    "rebuttal": "Reels engagement and monetization rate closing the gap with Feed/Stories",
                },
                {
                    "bear_case": "Regulatory headwinds (DMA, GDPR) and heavy AI/Reality Labs CapEx",
                    "rebuttal": "Core ads cash engine remains dominant; CapEx builds proprietary AI moat if ROIC holds",
                },
            ],
            "trust": [
                "Family of Apps network effect and ad targeting ROI",
                "Owner-operator leadership with rapid execution",
                "Strong cash conversion from core advertising",
            ],
            "worry": [
                "Escalating AI CapEx and Reality Labs operating losses",
                "EU DMA and global privacy regulations",
                "Short-form video competition",
            ],
            "watch": [
                "Family of Apps operating margin & ad impression / price-per-ad growth",
                "Annual CapEx guidance vs FCF conversion",
                "Reality Labs loss trajectory and Meta AI engagement",
            ],
        },
        "notes_md": """## Headwinds & Risks
- Privacy / Platform: Apple ATT impact; potential Android privacy changes.
- Regulations: GDPR, EU Digital Markets Act (DMA - cross-service data consent, messaging interoperability), CCPA/CPRA.
- Competition: Engagement and monetization vs TikTok and YouTube Shorts.
- Leadership note: Sheryl Sandberg stepped down as COO; Javier Olivan replaced her.""",
    },
    "TSLA": {
        "todos": [
            {"title": "Analyze Q3 2022 10-Q", "is_done": True, "category": "Financials"},
            {"title": "Research EV competition", "is_done": False, "category": "Competition"},
            {"title": "Research EV/TSLA battery supply chain", "is_done": False, "category": "Supply Chain"},
            {"title": "Profitability of FSD subscription model", "is_done": False, "category": "Business"},
        ],
        "questions": [
            {"question": "Is softening delivery growth a demand problem or production/cycle volatility?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "Automotive gross margin trajectory vs EV competitors?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "Dilution impact of Elon Musk compensation / 25% voting stake request?", "status": "open", "latest_answer": "", "source_quarter": ""},
        ],
        "thesis_json": {
            "main_reasons": [
                "Vertical integration across EV manufacturing, charging network, and energy storage",
                "Optionality in FSD software subscription and autonomous fleet",
                "Brand scale and direct-to-consumer distribution advantage",
            ],
            "short_thesis": [
                {
                    "bear_case": "EV price competition compressing automotive gross margins",
                    "rebuttal": "Energy generation/storage growth and high-margin software/FSD mix can offset auto margin pressure",
                }
            ],
            "trust": [
                "Manufacturing cost efficiency and Megapack energy storage growth",
                "Real-world driving data scale for FSD",
                "Strong balance sheet relative to legacy/EV peers",
            ],
            "worry": [
                "Auto gross margin compression and EV price wars",
                "FSD regulatory and technical timeline slippage",
                "Governance and key-man risk / stock dilution",
            ],
            "watch": [
                "Automotive gross margin ex-regulatory credits",
                "FSD take-rate & subscription revenue disclosure",
                "Energy storage deployment (GWh) and margin",
            ],
        },
        "notes_md": """## Key Research Focus
- Demand vs production schedule volatility.
- EV competitive margin comparison and cold-weather performance.
- Battery supply chain constraints as industry bottleneck.
- FSD subscription unit economics and governance/dilution risk.""",
    },
    "BKTI": {
        "todos": [
            {"title": "Check customer reviews of BKR 9000 and BK software", "is_done": False, "category": "Product"},
            {"title": "Verify standalone margin profile of BKR 9000", "is_done": False, "category": "Financials"},
            {"title": "Analyze new recurring SaaS/software model roadmap", "is_done": False, "category": "Business"},
        ],
        "questions": [
            {"question": "How good is BKR 9000 in field reliability compared to Motorola Solutions?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "What is the margin profile of BKR 9000 itself?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "How meaningful can the new software/SaaS model become?", "status": "open", "latest_answer": "", "source_quarter": ""},
        ],
        "thesis_json": {
            "main_reasons": [
                "Asset-light transition to contract manufacturing turned ROIC solidly positive",
                "Product mix shift to higher-margin BKR 9000 multi-band radio (42%+ gross margin guidance)",
                "Counter-positioning in niche wildfire / public-safety communications with insider buying",
            ],
            "short_thesis": [
                {
                    "bear_case": "Motorola Solutions dominates public safety radio market with deep entrenchment",
                    "rebuttal": "BKTI offers much lower-priced, value-focused multi-band radios tailored to budget-constrained agencies and wildfire crews",
                }
            ],
            "trust": [
                "CEO turnaround execution since 2021 and insider share purchases",
                "Contract manufacturing shift driving structural gross margin expansion",
                "Pricing power (5-10% price increase in April 2025)",
            ],
            "worry": [
                "Lumpy government/agency budget cycles",
                "Heavy reliance on BKR 9000 adoption curve",
                "Small-cap liquidity and customer concentration",
            ],
            "watch": [
                "Gross margin sustaining >= 42% target",
                "BKR 9000 order backlog and repeat agency orders",
                "Software / InteropONE recurring revenue traction",
            ],
        },
        "notes_md": """## Key Notes
- Possible moats: solid share in niche wildfire segment, counter-positioning (affordable valuable product to niche market), user-friendly software.
- Suspended dividend in 2022 to fund growth for new products like BKR 9000 (launched 2023).
- Transition into contract manufacturing instead of in-house -> ROIC turned positive with asset-light model.
- Decent amount of insider buys over past 3 years; CEO turned business around after joining in 2021.
- Margin improvement drivers: asset-light manufacturing, product mix shift to BKR 9000, 5-10% price increase in April 2025, 42% gross margin guidance for 2025.""",
    },
    "TGLS": {
        "todos": [
            {"title": "Verify why competitors cannot copy Colombia-based cost leadership", "is_done": False, "category": "Moat"},
            {"title": "Deep dive on margin improvement drivers and prior-year CapEx impact", "is_done": False, "category": "Financials"},
            {"title": "Review historical short-seller reports (two periods) and verify validity", "is_done": False, "category": "Risk"},
        ],
        "questions": [
            {"question": "Cost leadership: why can't US architectural glass competitors copy Tecnoglass's cost structure?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "What are the direct drivers of margin expansion, and how much came from prior-year CapEx?", "status": "open", "latest_answer": "", "source_quarter": ""},
            {"question": "Are the claims from the two historical short reports valid or resolved?", "status": "open", "latest_answer": "", "source_quarter": ""},
        ],
        "thesis_json": {
            "main_reasons": [
                "Vertically integrated architectural glass manufacturing in Colombia with structural cost advantage",
                "Strong US residential/commercial demand especially in hurricane-impact glass (Florida & Southeast)",
                "High operating margins and ROIC relative to traditional building-products peers",
            ],
            "short_thesis": [
                {
                    "bear_case": "Governance/related-party concerns raised in past short reports and housing cyclicality",
                    "rebuttal": "Need to verify governance remediation and balance sheet cash conversion against reported earnings",
                }
            ],
            "trust": [
                "Low-cost vertically integrated manufacturing footprint",
                "High-margin impact-resistant architectural glass niche",
            ],
            "worry": [
                "US commercial/residential construction cycle slowdown",
                "Tariff / FX / Colombia political risk",
                "Historical short-report governance allegations",
            ],
            "watch": [
                "Gross margin & cash flow conversion vs net income",
                "US backlog growth and single-family residential orders",
                "Tariff or trade policy updates affecting Colombian imports",
            ],
        },
        "notes_md": """## Research Focus
- Architectural glass leader (Tecnoglass, NYSE: TGLS).
- Core areas to verify: structural cost leadership durability, margin sustainability post-CapEx expansion, and objective review of past short-seller report claims.""",
    },
}


def main():
    raw_rows_path = STEP_DIR / "56" / "output.txt"
    raw_data = json.loads(raw_rows_path.read_text(encoding="utf-8"))
    rows = raw_data["results"]

    # Parse fetched large Notion pages (GOOGL=27, FTLF=28, GAMB=63, ITRN=64)
    fetched_pages = {
        "GOOGL": clean_notion_markup(load_step_json_text(27)),
        "FTLF": clean_notion_markup(load_step_json_text(28)),
        "GAMB": clean_notion_markup(load_step_json_text(63)),
        "ITRN": clean_notion_markup(load_step_json_text(64)),
    }

    by_ticker: dict[str, dict] = {}
    cleanup_log = []

    for r in rows:
        name = (r.get("Name") or "").strip()
        ticker = (r.get("Ticker") or "").strip()

        # Cleanup rule 1: Shyft Group / SHYF swapped
        if ticker == "Shyft Group" and name == "SHYF":
            ticker, name = "SHYF", "Shyft Group"
            cleanup_log.append("Swapped ticker/name for SHYF (Shyft Group)")

        # Cleanup rule 2: Technoglass missing ticker
        if name == "Technoglass" and not ticker:
            ticker = "TGLS"
            name = "Tecnoglass"
            cleanup_log.append("Filled missing ticker TGLS for Technoglass")

        # Cleanup rule 3: NIKE -> NKE
        if ticker == "NIKE":
            ticker = "NKE"
            cleanup_log.append("Corrected ticker NIKE -> NKE")

        # Cleanup rule 4: SQ -> XYZ (Block)
        if ticker == "SQ":
            ticker = "XYZ"
            cleanup_log.append("Updated Block ticker SQ -> XYZ")

        if not ticker:
            continue

        ticker = ticker.upper()
        tags = []
        raw_tags = r.get("Tags")
        if raw_tags:
            try:
                tags = json.loads(raw_tags)
            except Exception:
                tags = []

        status = r.get("Status") or "Not started"
        priority = r.get("Research Priority")
        circle = r.get("Circle of Competence")

        # Deduplicate (e.g., YETI appears twice)
        if ticker in by_ticker:
            existing = by_ticker[ticker]
            if (priority or 0) > (existing["research_priority"] or 0):
                existing["research_priority"] = priority
            if (circle or 0) > (existing["circle_of_competence"] or 0):
                existing["circle_of_competence"] = circle
            if tags:
                existing["tags"] = sorted(list(set(existing["tags"] + tags)))
            if r.get("Industry") and not existing["industry"]:
                existing["industry"] = r.get("Industry")
            if r.get("Country") and existing["country"] == "US":
                existing["country"] = r.get("Country")
            cleanup_log.append(f"Merged duplicate entry for {ticker}")
            continue

        notes_md = ""
        todos = []
        questions = []
        thesis_json = {
            "main_reasons": [],
            "short_thesis": [],
            "trust": [],
            "worry": [],
            "watch": [],
        }

        if ticker in fetched_pages and fetched_pages[ticker]:
            notes_md = fetched_pages[ticker]
            questions = extract_questions_from_md(notes_md)
        if ticker in INLINE_DETAILS:
            det = INLINE_DETAILS[ticker]
            notes_md = det["notes_md"]
            todos = det["todos"]
            questions = det["questions"]
            thesis_json = det["thesis_json"]

        # Seed structured thesis highlights for GOOGL & FTLF from their fetched notes
        if ticker == "GOOGL":
            thesis_json = {
                "main_reasons": [
                    "Dominant Search (~90% share) & YouTube scale with unmatched advertiser ecosystem",
                    "Google Cloud fastest-growing segment (~28% YoY in Q1 2025) driving margin diversification",
                    "Strong OCF (~$125B) returning 80-100% of FCF via buybacks",
                ],
                "short_thesis": [
                    {
                        "bear_case": "GenAI / ChatGPT threatens Search query volume and ad click-through rates",
                        "rebuttal": "Ecosystem (Chrome, Android, YouTube, Maps) + proprietary data + enterprise Cloud switching costs remain deep",
                    },
                    {
                        "bear_case": "Antitrust rulings on Apple default search deal ($15B+/yr) & elevated $75B AI CapEx",
                        "rebuttal": "Rising depreciation is real watch item; TAC growing slower than revenue supports core margin resilience",
                    },
                ],
                "trust": [
                    "Two-sided scale & network effect across Search, YouTube, Android, Chrome",
                    "Enterprise Cloud growth and high switching costs",
                    "High-margin core ad cash machine funding buybacks",
                ],
                "worry": [
                    "AI-generated answers cannibalizing ad click-through (dodged in Q1 2025 call)",
                    "CapEx surge ($22B -> $52.5B -> $75B) pushing up future depreciation",
                    "US/EU antitrust remedies on Search & AdTech",
                ],
                "watch": [
                    "Paid clicks & CPC trends as AI Overviews expand",
                    "Google Cloud revenue growth and operating margin expansion",
                    "CapEx intensity vs FCF conversion",
                ],
            }
            todos = [
                {"title": "Verify impact of AI Overviews on commercial search click-through rate", "is_done": False, "category": "Business"},
                {"title": "Model future depreciation step-up from $75B CapEx plan", "is_done": False, "category": "Financials"},
                {"title": "Track DOJ antitrust remedy timeline & Apple default search deal", "is_done": False, "category": "Regulatory"},
            ]
        elif ticker == "FTLF":
            thesis_json = {
                "main_reasons": [
                    "Owner-operator CEO Dayton Judd (12-13% individual stake, 60% insider ownership) with proven turnaround track record",
                    "Disciplined roll-up playbook: buy distressed/undervalued brands (MRC, MusclePharm, Irwin) with cash/debt (no equity dilution) and cut SG&A",
                    "Distribution synergy: push Amazon-native brands into retail (CVS, Walmart, GNC) and retail brands onto Amazon",
                ],
                "short_thesis": [
                    {
                        "bear_case": "Heavy channel concentration (66% Amazon, 23% GNC) and Q4 2024 GNC commercial dispute",
                        "rebuttal": "Irwin Naturals acquisition diversifies into CVS/Walmart and reduces GNC dependence; online sales still growing",
                    },
                    {
                        "bear_case": "Legacy FitLife wholesale revenue declined (-16% in 2024)",
                        "rebuttal": "High gross margin (41.3% ex-amortization) and accretive M&A at <6x pre-synergy EBITDA offset legacy wholesale drag",
                    },
                ],
                "trust": [
                    "CEO Dayton Judd's capital allocation discipline (opportunistic buybacks, no-equity M&A)",
                    "60% insider ownership aligned with minority shareholders",
                    "Proven post-acquisition SG&A cut and gross margin expansion playbook",
                ],
                "worry": [
                    "High dependence on Amazon (66%) and GNC (23%) channel terms",
                    "Integration & term-loan leverage risk from Irwin Naturals deal",
                    "Organic growth slowdown in legacy brands",
                ],
                "watch": [
                    "Organic revenue growth excluding acquisitions (Amazon vs wholesale)",
                    "Debt paydown pace and FCF conversion post-Irwin deal",
                    "Gross margin excluding step-up amortization sustaining >40%",
                ],
            }
            todos = [
                {"title": "Evaluate leverage vs Amazon & GNC post-Q4 2024 GNC dispute", "is_done": False, "category": "Channel"},
                {"title": "Track Irwin Naturals integration and CVS/Walmart cross-selling", "is_done": False, "category": "M&A"},
                {"title": "Build Bear/Mid/Bull valuation with debt paydown schedule", "is_done": False, "category": "Valuation"},
            ]

        by_ticker[ticker] = {
            "ticker": ticker,
            "name": name,
            "status": status,
            "research_priority": int(priority) if priority is not None else None,
            "circle_of_competence": int(circle) if circle is not None else None,
            "industry": r.get("Industry") or "",
            "country": r.get("Country") or "US",
            "tags": tags,
            "one_liner": (r.get("Description") or "").strip(),
            "reference_links": (r.get("Reference") or "").strip(),
            "thesis_json": thesis_json,
            "research_notes_md": notes_md,
            "todos": todos,
            "questions": questions,
            "target_price": None,
            "target_weight_pct": 18.0 if status == "Holding" else (3.0 if status == "In Research" else None),
            "notion_url": r.get("url") or "",
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

    # Sort: Holding -> In Research -> Not started -> Sold, then priority desc
    status_order = {"Holding": 0, "In Research": 1, "Not started": 2, "Sold": 3}
    stocks_list = sorted(
        by_ticker.values(),
        key=lambda x: (
            status_order.get(x["status"], 9),
            -(x["research_priority"] or 0),
            x["ticker"],
        ),
    )

    out = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "total_stocks": len(stocks_list),
        "cleanup_log": cleanup_log,
        "stocks": stocks_list,
    }
    out_path = DATA_DIR / "notion-seed.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Exported {len(stocks_list)} cleaned stocks to {out_path}")
    for msg in cleanup_log:
        print(" -", msg)


if __name__ == "__main__":
    main()
