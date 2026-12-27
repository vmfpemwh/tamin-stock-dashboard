#!/usr/bin/env python3
"""
Sync US Stock Screener Universe:
  1) SEC EDGAR company_tickers_exchange.json (major US exchanges: NYSE/NASDAQ/AMEX)
  2) SEC EDGAR bulk companyfacts.zip (10-K/10-Q XBRL fundamentals, cached)
  3) SEC EDGAR bulk submissions.zip (SIC -> GICS Sector & Industry, cached)
  4) Node yahoo-finance2 batch quote() + Yahoo v8 spark (3Y monthly momentum, Forward P/E, Market Cap, 52W High/Low)

Outputs:
  - /tmp/screener_universe.json
  - /tmp/screener_sql/batch_*.sql (ready for Supabase UPSERT)
"""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
import time
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any

SEC_UA = os.environ.get("SEC_USER_AGENT", "TaminStockDashboard contact@tamin.local")
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent

FACTS_ZIP = Path("/tmp/sec_companyfacts.zip")
SUBMISSIONS_ZIP = Path("/tmp/sec_submissions.zip")
SEC_CACHE_JSON = Path("/tmp/sec_fundamentals_cache.json")
SIC_CACHE_JSON = Path("/tmp/sec_sic_cache.json")
TICKERS_JSON = Path("/tmp/screener_tickers.json")
YAHOO_OUT_JSON = Path("/tmp/yahoo_batch_out.json")
OUT_JSON = Path("/tmp/screener_universe.json")
SQL_DIR = Path("/tmp/screener_sql")


def fetch_json(url: str, headers: dict[str, str], timeout: int = 25) -> Any:
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: Path, min_bytes: int, max_age_hours: int = 24) -> None:
    if (
        dest.exists()
        and (time.time() - dest.stat().st_mtime) < max_age_hours * 3600
        and dest.stat().st_size >= min_bytes
    ):
        print(f"[cache] Reusing {dest} ({dest.stat().st_size / 1e6:.1f} MB)")
        return
    print(f"[download] Fetching {url} -> {dest} ...")
    req = urllib.request.Request(url, headers={"User-Agent": SEC_UA})
    t0 = time.time()
    tmp = dest.with_suffix(".tmp")
    with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as f:
        total = 0
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            f.write(chunk)
            total += len(chunk)
    tmp.replace(dest)
    print(f"[download] Done: {total / 1e6:.1f} MB in {time.time() - t0:.1f}s")


def is_clean_ticker(sym: str) -> bool:
    if not sym or len(sym) > 5:
        return False
    if not re.match(r"^[A-Z]{1,5}$", sym):
        return False
    if len(sym) == 5 and sym[-1] in ("W", "R", "U"):
        return False
    return True


def sic_to_sector(sic_raw: Any) -> str | None:
    try:
        sic = int(str(sic_raw).strip())
    except Exception:
        return None
    if 100 <= sic <= 999:
        return "Consumer Staples"
    if 1000 <= sic <= 1299 or 1400 <= sic <= 1499:
        return "Basic Materials"
    if 1300 <= sic <= 1399 or 2900 <= sic <= 2999:
        return "Energy"
    if 1500 <= sic <= 1799:
        return "Industrials"
    if 2000 <= sic <= 2199:
        return "Consumer Staples"
    if 2200 <= sic <= 2399 or 2500 <= sic <= 2599 or 3100 <= sic <= 3199:
        return "Consumer Discretionary"
    if 2400 <= sic <= 2499 or 2600 <= sic <= 2699 or 2800 <= sic <= 2829 or 2850 <= sic <= 2899 or 3300 <= sic <= 3399:
        return "Basic Materials"
    if 2700 <= sic <= 2799 or 4800 <= sic <= 4899 or 7800 <= sic <= 7999:
        return "Communication Services"
    if 2830 <= sic <= 2836 or 3840 <= sic <= 3851 or 8000 <= sic <= 8099:
        return "Healthcare"
    if 2840 <= sic <= 2844 or 5400 <= sic <= 5499:
        return "Consumer Staples"
    if 3570 <= sic <= 3579 or 3660 <= sic <= 3679 or 3810 <= sic <= 3829 or 7370 <= sic <= 7379:
        return "Technology"
    if 3400 <= sic <= 3799 or 4000 <= sic <= 4799:
        return "Industrials"
    if 4900 <= sic <= 4999:
        return "Utilities"
    if 5000 <= sic <= 5199:
        return "Industrials"
    if 5200 <= sic <= 5999 or 7000 <= sic <= 7099:
        return "Consumer Discretionary"
    if 6500 <= sic <= 6599 or sic == 6798:
        return "Real Estate"
    if 6000 <= sic <= 6799:
        return "Financial Services"
    if 7200 <= sic <= 7699 or 8100 <= sic <= 8999:
        return "Industrials"
    return "Industrials"


def fetch_sec_tickers() -> dict[str, dict[str, Any]]:
    print("[universe] Fetching SEC company_tickers_exchange.json ...")
    sec_raw = fetch_json(
        "https://www.sec.gov/files/company_tickers_exchange.json",
        headers={"User-Agent": SEC_UA},
    )
    fields = sec_raw["fields"]
    idx_cik = fields.index("cik")
    idx_name = fields.index("name")
    idx_ticker = fields.index("ticker")
    idx_exch = fields.index("exchange")

    out: dict[str, dict[str, Any]] = {}
    for row in sec_raw["data"]:
        t = str(row[idx_ticker] or "").upper().strip()
        ex = str(row[idx_exch] or "").strip()
        if not is_clean_ticker(t):
            continue
        if ex not in ("Nasdaq", "NYSE", "CBOE", "NYSE American", "NYSE Arca", "AMEX"):
            continue
        norm_ex = "NASDAQ" if ex.lower() == "nasdaq" else ("NYSE" if ex == "NYSE" else "AMEX")
        out[t] = {
            "ticker": t,
            "cik": str(row[idx_cik]).zfill(10),
            "name": str(row[idx_name] or t).strip(),
            "exchange": norm_ex,
        }
    print(f"[universe] SEC major exchange tickers: {len(out)}")
    return out


def load_or_build_sic_map(ciks: set[str]) -> dict[str, tuple[str | None, str | None]]:
    if SIC_CACHE_JSON.exists() and (time.time() - SIC_CACHE_JSON.stat().st_mtime) < 7 * 86400:
        print(f"[cache] Reusing {SIC_CACHE_JSON}")
        return json.loads(SIC_CACHE_JSON.read_text(encoding="utf-8"))

    download_file(
        "https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip",
        SUBMISSIONS_ZIP,
        min_bytes=100_000_000,
        max_age_hours=72,
    )
    print(f"[sic] Extracting SIC sector/industry for {len(ciks)} CIKs ...")
    t0 = time.time()
    sic_map: dict[str, tuple[str | None, str | None]] = {}
    with zipfile.ZipFile(SUBMISSIONS_ZIP, "r") as zf:
        names = set(zf.namelist())
        for cik in ciks:
            fname = f"CIK{cik}.json"
            if fname not in names:
                continue
            try:
                raw = json.loads(zf.read(fname).decode("utf-8"))
                sec = sic_to_sector(raw.get("sic"))
                ind = str(raw.get("sicDescription") or "").strip().title() or None
                sic_map[cik] = (sec, ind)
            except Exception:
                continue
    SIC_CACHE_JSON.write_text(json.dumps(sic_map), encoding="utf-8")
    print(f"[sic] Mapped {len(sic_map)} CIKs in {time.time() - t0:.1f}s")
    return sic_map


def days_between(s: str, e: str) -> int:
    try:
        return (datetime.strptime(e[:10], "%Y-%m-%d") - datetime.strptime(s[:10], "%Y-%m-%d")).days
    except Exception:
        return 0


def extract_flow_series(
    facts_root: dict[str, Any], tags: list[str], unit: str = "USD"
) -> tuple[dict[str, float], dict[str, float]]:
    us_gaap = facts_root.get("us-gaap") or {}
    ifrs = facts_root.get("ifrs-full") or {}

    annual: dict[str, tuple[int, str, float, str]] = {}
    quarterly: dict[str, tuple[int, str, float, str]] = {}
    ytd6: dict[str, tuple[int, str, float, str]] = {}
    ytd9: dict[str, tuple[int, str, float, str]] = {}

    for prio, tag in enumerate(tags):
        node = us_gaap.get(tag) or ifrs.get(tag)
        if not node:
            continue
        rows = (node.get("units") or {}).get(unit) or []
        for r in rows:
            val = r.get("val")
            start = r.get("start")
            end = r.get("end")
            form = r.get("form")
            if val is None or not start or not end or form not in ("10-K", "10-Q", "20-F"):
                continue
            if end < "2018-01-01":
                continue
            days = days_between(start, end)
            filed = r.get("filed") or end
            item = (prio, filed, float(val), start)

            if 330 <= days <= 400:
                prev = annual.get(end)
                if not prev or prio < prev[0] or (prio == prev[0] and filed > prev[1]):
                    annual[end] = item
            elif 65 <= days <= 115:
                prev = quarterly.get(end)
                if not prev or prio < prev[0] or (prio == prev[0] and filed > prev[1]):
                    quarterly[end] = item
            elif 155 <= days <= 210:
                prev = ytd6.get(end)
                if not prev or prio < prev[0] or (prio == prev[0] and filed > prev[1]):
                    ytd6[end] = item
            elif 245 <= days <= 300:
                prev = ytd9.get(end)
                if not prev or prio < prev[0] or (prio == prev[0] and filed > prev[1]):
                    ytd9[end] = item

    q_by_start: dict[str, list[tuple[str, float]]] = {}
    for end, (_, _, v, st) in quarterly.items():
        q_by_start.setdefault(st, []).append((end, v))

    for end, (p, f, v6, st) in ytd6.items():
        if end in quarterly:
            continue
        q1s = [v for e1, v in q_by_start.get(st, []) if e1 < end]
        if q1s:
            quarterly[end] = (p, f, v6 - q1s[0], st)

    y6_by_start = {st: (end, v) for end, (_, _, v, st) in ytd6.items()}
    for end, (p, f, v9, st) in ytd9.items():
        if end in quarterly:
            continue
        if st in y6_by_start and y6_by_start[st][0] < end:
            quarterly[end] = (p, f, v9 - y6_by_start[st][1], st)

    y9_by_start = {st: (end, v) for end, (_, _, v, st) in ytd9.items()}
    for end, (p, f, vann, st) in annual.items():
        if end in quarterly:
            continue
        if st in y9_by_start and y9_by_start[st][0] < end:
            quarterly[end] = (p, f, vann - y9_by_start[st][1], st)

    return (
        {k: v[2] for k, v in annual.items()},
        {k: v[2] for k, v in quarterly.items()},
    )


def extract_instant_series(
    facts_root: dict[str, Any], tags: list[str], unit: str = "USD"
) -> dict[str, float]:
    us_gaap = facts_root.get("us-gaap") or {}
    ifrs = facts_root.get("ifrs-full") or {}
    dei = facts_root.get("dei") or {}
    out: dict[str, tuple[int, str, float]] = {}

    for prio, tag in enumerate(tags):
        node = us_gaap.get(tag) or ifrs.get(tag) or dei.get(tag)
        if not node:
            continue
        rows = (node.get("units") or {}).get(unit) or []
        for r in rows:
            val = r.get("val")
            end = r.get("end")
            form = r.get("form")
            if val is None or not end or form not in ("10-K", "10-Q", "20-F"):
                continue
            if end < "2018-01-01":
                continue
            filed = r.get("filed") or end
            prev = out.get(end)
            if not prev or prio < prev[0] or (prio == prev[0] and filed > prev[1]):
                out[end] = (prio, filed, float(val))
    return {k: v[2] for k, v in out.items()}


def latest_before(d: dict[str, float], target: str, max_days: int = 20) -> float | None:
    if target in d:
        return d[target]
    best = None
    best_diff = max_days + 1
    for k, v in d.items():
        diff = abs(days_between(k, target))
        if diff < best_diff:
            best_diff = diff
            best = v
    return best


def calc_ttm(annual: dict[str, float], quarterly: dict[str, float]) -> float | None:
    qs = sorted(quarterly.keys())
    if len(qs) >= 4:
        last4 = qs[-4:]
        span = days_between(last4[0], last4[-1])
        if 230 <= span <= 325:
            return sum(quarterly[k] for k in last4)
    anns = sorted(annual.keys())
    if anns:
        return annual[anns[-1]]
    return None


def calc_cagr(values_by_year: list[tuple[str, float]], years_back: int) -> float | None:
    if len(values_by_year) < 2:
        return None
    end_d, end_v = values_by_year[-1]
    if end_v <= 0:
        return None
    target_days = years_back * 365
    best = None
    best_err = 120
    for d, v in values_by_year[:-1]:
        span = days_between(d, end_d)
        err = abs(span - target_days)
        if err < best_err and v > 0:
            best_err = err
            best = (span / 365.25, v)
    if not best:
        return None
    yrs, start_v = best
    if yrs <= 0.5 or start_v <= 0:
        return None
    return ((end_v / start_v) ** (1.0 / yrs) - 1.0) * 100.0


def safe_round(v: float | None, digits: int = 2, cap: float | None = 10000.0) -> float | None:
    if v is None or not math.isfinite(v):
        return None
    if cap is not None and abs(v) > cap:
        return None
    return round(v, digits)


def parse_cik_fundamentals(facts: dict[str, Any]) -> dict[str, Any]:
    rev_a, rev_q = extract_flow_series(facts, [
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "Revenues",
        "SalesRevenueNet",
        "RevenueFromContractWithCustomerIncludingAssessedTax",
        "Revenue",
    ])
    gp_a, gp_q = extract_flow_series(facts, ["GrossProfit"])
    cogs_a, cogs_q = extract_flow_series(facts, [
        "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfRevenue"
    ])
    ebit_a, ebit_q = extract_flow_series(facts, [
        "OperatingIncomeLoss", "ProfitLossFromOperatingActivities"
    ])
    sga_a, sga_q = extract_flow_series(facts, [
        "SellingGeneralAndAdministrativeExpense", "OperatingExpenses"
    ])
    rnd_a, rnd_q = extract_flow_series(facts, ["ResearchAndDevelopmentExpense"])
    da_a, da_q = extract_flow_series(facts, [
        "DepreciationDepletionAndAmortization",
        "DepreciationAndAmortization",
        "Depreciation",
    ])
    int_a, int_q = extract_flow_series(facts, [
        "InterestExpense", "InterestExpenseDebt", "InterestExpenseNonoperating"
    ])
    pretax_a, pretax_q = extract_flow_series(facts, [
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
        "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    ])
    tax_a, tax_q = extract_flow_series(facts, ["IncomeTaxExpenseBenefit"])
    net_a, net_q = extract_flow_series(facts, [
        "NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"
    ])
    eps_a, eps_q = extract_flow_series(
        facts,
        ["EarningsPerShareDiluted", "EarningsPerShareBasic", "DilutedEarningsLossPerShare"],
        unit="USD/shares",
    )
    ocf_a, ocf_q = extract_flow_series(facts, [
        "NetCashProvidedByUsedInOperatingActivities",
        "CashFlowsFromUsedInOperatingActivities",
    ])
    capex_a, capex_q = extract_flow_series(facts, [
        "PaymentsToAcquirePropertyPlantAndEquipment",
        "PaymentsToAcquireProductiveAssets",
        "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
    ])
    div_a, div_q = extract_flow_series(facts, [
        "PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "DividendsCommonStockCash"
    ])

    cash_i = extract_instant_series(facts, [
        "CashCashEquivalentsAndShortTermInvestments",
        "CashAndCashEquivalentsAtCarryingValue",
        "CashAndCashEquivalents",
    ])
    lt_debt_i = extract_instant_series(facts, [
        "LongTermDebtNoncurrent", "LongTermDebt", "LongTermDebtAndCapitalLeaseObligations"
    ])
    st_debt_i = extract_instant_series(facts, [
        "ShortTermBorrowings", "LongTermDebtCurrent", "DebtCurrent"
    ])
    eq_i = extract_instant_series(facts, [
        "StockholdersEquity",
        "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
        "Equity",
    ])
    assets_i = extract_instant_series(facts, ["Assets"])
    liab_i = extract_instant_series(facts, ["Liabilities"])
    cur_assets_i = extract_instant_series(facts, ["AssetsCurrent"])
    cur_liab_i = extract_instant_series(facts, ["LiabilitiesCurrent"])
    re_i = extract_instant_series(facts, ["RetainedEarningsAccumulatedDeficit"])
    shares_i = extract_instant_series(
        facts,
        ["CommonStockSharesOutstanding", "EntityCommonStockSharesOutstanding"],
        unit="shares",
    )

    rev_ttm = calc_ttm(rev_a, rev_q)
    gp_ttm = calc_ttm(gp_a, gp_q)
    cogs_ttm = calc_ttm(cogs_a, cogs_q)
    if rev_ttm is None and gp_ttm is not None and cogs_ttm is not None:
        rev_ttm = gp_ttm + cogs_ttm
    if gp_ttm is None and rev_ttm is not None and cogs_ttm is not None:
        gp_ttm = rev_ttm - cogs_ttm

    ebit_ttm = calc_ttm(ebit_a, ebit_q)
    sga_ttm = calc_ttm(sga_a, sga_q)
    rnd_ttm = calc_ttm(rnd_a, rnd_q)
    pretax_ttm = calc_ttm(pretax_a, pretax_q)
    int_ttm = calc_ttm(int_a, int_q)
    if ebit_ttm is None and gp_ttm is not None and sga_ttm is not None:
        ebit_ttm = gp_ttm - sga_ttm - (rnd_ttm or 0.0)
    if ebit_ttm is None and pretax_ttm is not None:
        ebit_ttm = pretax_ttm + max(0.0, abs(int_ttm or 0.0))

    da_ttm = calc_ttm(da_a, da_q)
    da_abs = abs(da_ttm) if da_ttm is not None else None
    ebitda_ttm = (ebit_ttm + da_abs) if (ebit_ttm is not None and da_abs is not None) else None
    net_ttm = calc_ttm(net_a, net_q)
    eps_ttm = calc_ttm(eps_a, eps_q)
    ocf_ttm = calc_ttm(ocf_a, ocf_q)
    capex_raw = calc_ttm(capex_a, capex_q)
    capex_ttm = abs(capex_raw) if capex_raw is not None else None
    fcf_ttm = (ocf_ttm - capex_ttm) if (ocf_ttm is not None and capex_ttm is not None) else None
    div_raw = calc_ttm(div_a, div_q)
    div_ttm = abs(div_raw) if div_raw is not None else None

    all_bs_dates = sorted(set(list(assets_i.keys()) + list(eq_i.keys()) + list(cash_i.keys())))
    latest_bs = all_bs_dates[-1] if all_bs_dates else None

    cash = latest_before(cash_i, latest_bs) if latest_bs else None
    lt_debt = latest_before(lt_debt_i, latest_bs) if latest_bs else None
    st_debt = latest_before(st_debt_i, latest_bs) if latest_bs else None
    total_debt = ((lt_debt or 0.0) + (st_debt or 0.0)) if (lt_debt is not None or st_debt is not None) else None
    equity = latest_before(eq_i, latest_bs) if latest_bs else None
    assets = latest_before(assets_i, latest_bs) if latest_bs else None
    liab = latest_before(liab_i, latest_bs) if latest_bs else (
        (assets - equity) if (assets is not None and equity is not None) else None
    )
    cur_assets = latest_before(cur_assets_i, latest_bs) if latest_bs else None
    cur_liab = latest_before(cur_liab_i, latest_bs) if latest_bs else None
    re_val = latest_before(re_i, latest_bs) if latest_bs else None
    shares = latest_before(shares_i, latest_bs, 60) if latest_bs else (
        shares_i[sorted(shares_i.keys())[-1]] if shares_i else None
    )

    net_debt = ((total_debt or 0.0) - (cash or 0.0)) if (total_debt is not None or cash is not None) else None

    eff_tax = 0.21
    tax_ttm = calc_ttm(tax_a, tax_q)
    if pretax_ttm and pretax_ttm > 0 and tax_ttm is not None:
        r = tax_ttm / pretax_ttm
        if 0.0 <= r <= 0.45:
            eff_tax = r

    ic = (equity + (total_debt or 0.0) - (cash or 0.0)) if equity is not None else None
    roic = ((ebit_ttm * (1.0 - eff_tax)) / ic * 100.0) if (ebit_ttm is not None and ic and ic > 0) else None
    croic = (fcf_ttm / ic * 100.0) if (fcf_ttm is not None and ic and ic > 0) else None
    roe = (net_ttm / equity * 100.0) if (net_ttm is not None and equity and equity > 0) else None
    roa = (net_ttm / assets * 100.0) if (net_ttm is not None and assets and assets > 0) else None

    ann_dates = sorted(set(list(rev_a.keys()) + list(ebit_a.keys()) + list(net_a.keys())))
    recent5 = ann_dates[-5:]
    roic_list: list[float] = []
    opm_list: list[float] = []
    rev_series: list[tuple[str, float]] = []
    ebit_series: list[tuple[str, float]] = []
    eps_series: list[tuple[str, float]] = []
    fcf_series: list[tuple[str, float]] = []
    bvps_series: list[tuple[str, float]] = []
    shares_series: list[tuple[str, float]] = []

    for d in ann_dates[-7:]:
        rv = rev_a.get(d)
        if rv is None and d in gp_a and d in cogs_a:
            rv = gp_a[d] + cogs_a[d]
        eb = ebit_a.get(d)
        if eb is None and d in gp_a and d in sga_a:
            eb = gp_a[d] - sga_a[d] - rnd_a.get(d, 0.0)
        if eb is None and d in pretax_a:
            eb = pretax_a[d] + max(0.0, abs(int_a.get(d, 0.0)))
        ep = eps_a.get(d)
        oc = ocf_a.get(d)
        cx = abs(capex_a[d]) if d in capex_a else None
        fc = (oc - cx) if (oc is not None and cx is not None) else None
        eq_y = latest_before(eq_i, d)
        sh_y = latest_before(shares_i, d, 60)

        if rv is not None:
            rev_series.append((d, rv))
        if eb is not None:
            ebit_series.append((d, eb))
        if ep is not None:
            eps_series.append((d, ep))
        if fc is not None:
            fcf_series.append((d, fc))
        if eq_y is not None and sh_y and sh_y > 0:
            bvps_series.append((d, eq_y / sh_y))
        if sh_y and sh_y > 0:
            shares_series.append((d, sh_y))

        if d in recent5:
            if eb is not None and rv and rv > 0:
                opm_list.append(eb / rv * 100.0)
            ltd_y = latest_before(lt_debt_i, d) or 0.0
            std_y = latest_before(st_debt_i, d) or 0.0
            csh_y = latest_before(cash_i, d) or 0.0
            if eb is not None and eq_y is not None:
                ic_y = eq_y + ltd_y + std_y - csh_y
                if ic_y > 0:
                    tx_r = 0.21
                    pt_y = pretax_a.get(d)
                    tx_y = tax_a.get(d)
                    if pt_y and pt_y > 0 and tx_y is not None:
                        rr = tx_y / pt_y
                        if 0.0 <= rr <= 0.45:
                            tx_r = rr
                    r_val = (eb * (1.0 - tx_r)) / ic_y * 100.0
                    if -200 <= r_val <= 300:
                        roic_list.append(r_val)

    roic_5y_avg = (sum(roic_list) / len(roic_list)) if roic_list else roic
    opm_5y_avg = (sum(opm_list) / len(opm_list)) if opm_list else (
        (ebit_ttm / rev_ttm * 100.0) if (ebit_ttm is not None and rev_ttm and rev_ttm > 0) else None
    )

    shares_change_3y = None
    if len(shares_series) >= 2:
        end_d, end_sh = shares_series[-1]
        best = None
        best_err = 120
        for d, sh in shares_series[:-1]:
            err = abs(days_between(d, end_d) - 3 * 365)
            if err < best_err and sh > 0:
                best_err = err
                best = sh
        if best:
            shares_change_3y = (end_sh - best) / best * 100.0

    # Piotroski F-Score (0-9)
    piotroski_f = None
    if len(ann_dates) >= 2:
        d1, d0 = ann_dates[-1], ann_dates[-2]
        a1 = latest_before(assets_i, d1)
        a0 = latest_before(assets_i, d0)
        n1, n0 = net_a.get(d1), net_a.get(d0)
        o1 = ocf_a.get(d1)
        if a1 and a1 > 0 and a0 and a0 > 0 and n1 is not None and n0 is not None and o1 is not None:
            score = 0
            roa1, roa0 = n1 / a1, n0 / a0
            if roa1 > 0:
                score += 1
            if o1 > 0:
                score += 1
            if roa1 > roa0:
                score += 1
            if o1 > n1:
                score += 1
            lt1, lt0 = (latest_before(lt_debt_i, d1) or 0.0), (latest_before(lt_debt_i, d0) or 0.0)
            if (lt1 / a1) <= (lt0 / a0):
                score += 1
            ca1, cl1 = latest_before(cur_assets_i, d1), latest_before(cur_liab_i, d1)
            ca0, cl0 = latest_before(cur_assets_i, d0), latest_before(cur_liab_i, d0)
            if ca1 and cl1 and cl1 > 0 and ca0 and cl0 and cl0 > 0 and (ca1 / cl1) > (ca0 / cl0):
                score += 1
            sh1, sh0 = latest_before(shares_i, d1, 60), latest_before(shares_i, d0, 60)
            if sh1 and sh0 and sh1 <= sh0 * 1.01:
                score += 1
            r1, r0 = rev_a.get(d1), rev_a.get(d0)
            g1, g0 = gp_a.get(d1), gp_a.get(d0)
            if r1 and r1 > 0 and r0 and r0 > 0:
                if g1 is not None and g0 is not None and (g1 / r1) > (g0 / r0):
                    score += 1
                if (r1 / a1) > (r0 / a0):
                    score += 1
            piotroski_f = score

    def pct(num: float | None, den: float | None) -> float | None:
        return (num / den * 100.0) if (num is not None and den is not None and den > 0) else None

    def mult(num: float | None, den: float | None) -> float | None:
        return (num / den) if (num is not None and den is not None and den > 0) else None

    eps_3y_hist = [v for _, v in eps_series[-3:] if v > 0]
    wc = (cur_assets - cur_liab) if (cur_assets is not None and cur_liab is not None) else None

    return {
        "roic": safe_round(roic, 2, cap=300),
        "roic_5y_avg": safe_round(roic_5y_avg, 2, cap=300),
        "roe": safe_round(roe, 2, cap=500),
        "roa": safe_round(roa, 2, cap=200),
        "croic": safe_round(croic, 2, cap=300),
        "gross_margin": safe_round(pct(gp_ttm, rev_ttm), 2, cap=100),
        "operating_margin": safe_round(pct(ebit_ttm, rev_ttm), 2, cap=200),
        "operating_margin_5y_avg": safe_round(opm_5y_avg, 2, cap=200),
        "net_margin": safe_round(pct(net_ttm, rev_ttm), 2, cap=200),
        "ebitda_margin": safe_round(pct(ebitda_ttm, rev_ttm), 2, cap=200),
        "fcf_margin": safe_round(pct(fcf_ttm, rev_ttm), 2, cap=200),
        "capex_margin": safe_round(pct(capex_ttm, rev_ttm), 2, cap=200),
        "asset_turnover": safe_round(mult(rev_ttm, assets), 2, cap=50),
        "fcf_conversion": safe_round(pct(fcf_ttm, net_ttm), 1, cap=1000),
        "revenue_ttm_m": safe_round(rev_ttm / 1e6, 1, cap=1e7) if rev_ttm is not None else None,
        "gross_profit_ttm_m": safe_round(gp_ttm / 1e6, 1, cap=1e7) if gp_ttm is not None else None,
        "operating_income_ttm_m": safe_round(ebit_ttm / 1e6, 1, cap=1e7) if ebit_ttm is not None else None,
        "ebitda_ttm_m": safe_round(ebitda_ttm / 1e6, 1, cap=1e7) if ebitda_ttm is not None else None,
        "net_income_ttm_m": safe_round(net_ttm / 1e6, 1, cap=1e7) if net_ttm is not None else None,
        "fcf_ttm_m": safe_round(fcf_ttm / 1e6, 1, cap=1e7) if fcf_ttm is not None else None,
        "ocf_ttm_m": safe_round(ocf_ttm / 1e6, 1, cap=1e7) if ocf_ttm is not None else None,
        "capex_ttm_m": safe_round(capex_ttm / 1e6, 1, cap=1e7) if capex_ttm is not None else None,
        "diluted_eps_ttm": safe_round(eps_ttm, 2, cap=10000),
        "total_cash_m": safe_round(cash / 1e6, 1, cap=1e7) if cash is not None else None,
        "total_debt_m": safe_round(total_debt / 1e6, 1, cap=1e7) if total_debt is not None else None,
        "net_debt_m": safe_round(net_debt / 1e6, 1, cap=1e7) if net_debt is not None else None,
        "equity_m": safe_round(equity / 1e6, 1, cap=1e7) if equity is not None else None,
        "shares_m": safe_round(shares / 1e6, 2, cap=1e6) if shares is not None else None,
        "revenue_growth_1y": safe_round(calc_cagr(rev_series, 1), 2, cap=500),
        "revenue_cagr_3y": safe_round(calc_cagr(rev_series, 3), 2, cap=300),
        "revenue_cagr_5y": safe_round(calc_cagr(rev_series, 5), 2, cap=200),
        "operating_income_growth_1y": safe_round(calc_cagr(ebit_series, 1), 2, cap=500),
        "operating_income_cagr_3y": safe_round(calc_cagr(ebit_series, 3), 2, cap=300),
        "eps_growth_1y": safe_round(calc_cagr(eps_series, 1), 2, cap=500),
        "eps_cagr_3y": safe_round(calc_cagr(eps_series, 3), 2, cap=300),
        "eps_cagr_5y": safe_round(calc_cagr(eps_series, 5), 2, cap=200),
        "fcf_growth_1y": safe_round(calc_cagr(fcf_series, 1), 2, cap=500),
        "fcf_cagr_3y": safe_round(calc_cagr(fcf_series, 3), 2, cap=300),
        "bvps_cagr_3y": safe_round(calc_cagr(bvps_series, 3), 2, cap=300),
        "shares_change_3y_pct": safe_round(shares_change_3y, 2, cap=500),
        "debt_to_equity": safe_round(mult(total_debt, equity), 2, cap=200),
        "net_debt_to_ebitda": safe_round(
            (net_debt / ebitda_ttm) if (net_debt is not None and ebitda_ttm and ebitda_ttm > 0) else None,
            2,
            cap=100,
        ),
        "total_debt_to_fcf": safe_round(mult(total_debt, fcf_ttm), 2, cap=200),
        "current_ratio": safe_round(mult(cur_assets, cur_liab), 2, cap=100),
        "cash_ratio": safe_round(mult(cash, cur_liab), 2, cap=100),
        "interest_coverage": safe_round(
            (ebit_ttm / abs(int_ttm)) if (ebit_ttm is not None and int_ttm and abs(int_ttm) > 0) else None,
            2,
            cap=500,
        ),
        "piotroski_f": piotroski_f,
        "fiscal_year_end": ann_dates[-1] if ann_dates else None,
        # Raw helpers for Altman Z & valuation recomputation after Yahoo quote
        "_div_ttm_m": (div_ttm / 1e6) if div_ttm is not None else None,
        "_eps_3y_avg": (sum(eps_3y_hist) / len(eps_3y_hist)) if eps_3y_hist else None,
        "_assets_m": (assets / 1e6) if assets is not None else None,
        "_liab_m": (liab / 1e6) if liab is not None else None,
        "_wc_m": (wc / 1e6) if wc is not None else None,
        "_re_m": (re_val / 1e6) if re_val is not None else None,
    }


def load_or_parse_sec_fundamentals(ciks: set[str]) -> dict[str, dict[str, Any]]:
    if SEC_CACHE_JSON.exists() and (time.time() - SEC_CACHE_JSON.stat().st_mtime) < 24 * 3600:
        print(f"[cache] Reusing parsed SEC fundamentals {SEC_CACHE_JSON}")
        return json.loads(SEC_CACHE_JSON.read_text(encoding="utf-8"))

    download_file(
        "https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip",
        FACTS_ZIP,
        min_bytes=100_000_000,
        max_age_hours=24,
    )
    print(f"[xbrl] Streaming {len(ciks)} CIKs from {FACTS_ZIP} ...")
    t0 = time.time()
    out: dict[str, dict[str, Any]] = {}
    with zipfile.ZipFile(FACTS_ZIP, "r") as zf:
        names = set(zf.namelist())
        for cik in ciks:
            fname = f"CIK{cik}.json"
            if fname not in names:
                continue
            try:
                raw = json.loads(zf.read(fname).decode("utf-8"))
                facts = raw.get("facts") or {}
                out[cik] = parse_cik_fundamentals(facts)
            except Exception:
                continue
    SEC_CACHE_JSON.write_text(json.dumps(out), encoding="utf-8")
    print(f"[xbrl] Parsed & cached {len(out)} CIKs in {time.time() - t0:.1f}s")
    return out


def sql_literal(val: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float)):
        if not math.isfinite(val):
            return "NULL"
        return str(val)
    s = str(val).replace("'", "''")
    return f"'{s}'"


COLUMNS = [
    "ticker", "cik", "name", "exchange", "sector", "industry", "country",
    "price", "market_cap_m", "enterprise_value_m",
    "pe_ttm", "forward_pe", "peg_ratio", "pe_3y_avg", "pe_vs_3y_avg_pct",
    "pb_ratio", "ps_ratio", "p_fcf", "ev_ebitda", "ev_ebit", "ev_revenue",
    "fcf_yield", "earnings_yield", "dividend_yield",
    "roic", "roic_5y_avg", "roe", "roa", "croic",
    "gross_margin", "operating_margin", "operating_margin_5y_avg",
    "net_margin", "ebitda_margin", "fcf_margin", "capex_margin",
    "asset_turnover", "fcf_conversion",
    "revenue_ttm_m", "gross_profit_ttm_m", "operating_income_ttm_m",
    "ebitda_ttm_m", "net_income_ttm_m", "fcf_ttm_m", "ocf_ttm_m",
    "capex_ttm_m", "diluted_eps_ttm", "total_cash_m", "total_debt_m",
    "net_debt_m", "equity_m", "shares_m",
    "revenue_growth_1y", "revenue_cagr_3y", "revenue_cagr_5y",
    "operating_income_growth_1y", "operating_income_cagr_3y",
    "eps_growth_1y", "eps_cagr_3y", "eps_cagr_5y",
    "fcf_growth_1y", "fcf_cagr_3y", "bvps_cagr_3y", "shares_change_3y_pct",
    "debt_to_equity", "net_debt_to_ebitda", "total_debt_to_fcf",
    "current_ratio", "cash_ratio", "interest_coverage", "altman_z", "piotroski_f",
    "return_1m", "return_3m", "return_6m", "return_1y",
    "high_52w", "low_52w", "pct_from_52w_low", "pct_from_52w_high",
    "beta", "analyst_target", "upside_to_target_pct", "fiscal_year_end",
]


def write_sql_batches(rows: list[dict[str, Any]], batch_size: int = 400) -> list[Path]:
    SQL_DIR.mkdir(parents=True, exist_ok=True)
    for old in SQL_DIR.glob("batch_*.sql"):
        old.unlink()

    col_list = ", ".join(COLUMNS)
    update_clause = ", ".join(
        f"{c} = EXCLUDED.{c}" for c in COLUMNS if c != "ticker"
    ) + ", metrics_updated_at = now(), price_updated_at = now()"

    out_files: list[Path] = []
    for i in range(0, len(rows), batch_size):
        chunk = rows[i : i + batch_size]
        values_sql = [
            "(" + ", ".join(sql_literal(r.get(c)) for c in COLUMNS) + ")"
            for r in chunk
        ]
        sql = (
            f"INSERT INTO public.screener_universe ({col_list}) VALUES\n"
            + ",\n".join(values_sql)
            + f"\nON CONFLICT (ticker) DO UPDATE SET {update_clause};\n"
        )
        p = SQL_DIR / f"batch_{i // batch_size:02d}.sql"
        p.write_text(sql, encoding="utf-8")
        out_files.append(p)
    return out_files


def main() -> None:
    t0 = time.time()
    sec_tickers = fetch_sec_tickers()
    all_ciks = {v["cik"] for v in sec_tickers.values()}

    sec_fund = load_or_parse_sec_fundamentals(all_ciks)
    sic_map = load_or_build_sic_map(all_ciks)

    # Filter tickers that have SEC fundamentals
    candidate_tickers = [
        t for t, info in sec_tickers.items()
        if info["cik"] in sec_fund
        and (
            sec_fund[info["cik"]].get("revenue_ttm_m") is not None
            or sec_fund[info["cik"]].get("equity_m") is not None
        )
    ]
    print(f"[candidates] Tickers with SEC fundamentals: {len(candidate_tickers)}")

    # Run Node yahoo-finance2 batch quote + 3Y monthly spark
    TICKERS_JSON.write_text(json.dumps(candidate_tickers), encoding="utf-8")
    subprocess.run(
        ["node", str(SCRIPT_DIR / "fetch_yahoo_batch.mjs"), str(TICKERS_JSON), str(YAHOO_OUT_JSON)],
        cwd=str(PROJECT_DIR),
        check=True,
    )
    yahoo_data: dict[str, dict[str, Any]] = json.loads(YAHOO_OUT_JSON.read_text(encoding="utf-8"))

    # Merge SEC fundamentals + SIC sector + Yahoo quotes/momentum
    rows: list[dict[str, Any]] = []
    for sym in candidate_tickers:
        yq = yahoo_data.get(sym)
        if not yq:
            continue
        price = yq.get("price")
        if not price or price <= 0:
            continue
        if yq.get("quoteType") in ("ETF", "MUTUALFUND"):
            continue

        info = sec_tickers[sym]
        f = dict(sec_fund[info["cik"]])
        sector, industry = sic_map.get(info["cik"], (None, None))

        mcap_raw = yq.get("marketCap")
        mcap_m = (mcap_raw / 1e6) if (mcap_raw and mcap_raw > 0) else (
            (f["shares_m"] * price) if (f.get("shares_m") and f["shares_m"] > 0) else None
        )
        if not mcap_m or mcap_m < 10.0:
            continue

        net_debt_m = f.get("net_debt_m")
        ev_m = (mcap_m + net_debt_m) if net_debt_m is not None else mcap_m

        rev_m = f.get("revenue_ttm_m")
        ebit_m = f.get("operating_income_ttm_m")
        ebitda_m = f.get("ebitda_ttm_m")
        net_m = f.get("net_income_ttm_m")
        fcf_m = f.get("fcf_ttm_m")
        eq_m = f.get("equity_m")
        div_m = f.get("_div_ttm_m")

        pe_ttm = yq.get("trailingPE")
        if pe_ttm is None and net_m and net_m > 0:
            pe_ttm = mcap_m / net_m
        fwd_pe = yq.get("forwardPE")
        pb = yq.get("priceToBook")
        if pb is None and eq_m and eq_m > 0:
            pb = mcap_m / eq_m

        # 3Y Avg P/E and P/E % of 3Y Avg P/E
        pe_3y_avg = None
        pe_vs_3y_pct = None
        avg_3y_p = yq.get("avg3yPrice")
        eps_3y = f.get("_eps_3y_avg")
        if avg_3y_p and eps_3y and eps_3y > 0:
            pe3 = avg_3y_p / eps_3y
            if 0 < pe3 < 1000:
                pe_3y_avg = safe_round(pe3, 2, cap=1000)
                if pe_ttm and pe_ttm > 0:
                    pe_vs_3y_pct = safe_round(pe_ttm / pe3 * 100.0, 1, cap=2000)

        # PEG (use Forward P/E if available else TTM P/E, divided by 3Y EPS CAGR)
        peg = None
        eps_cagr = f.get("eps_cagr_3y")
        pe_for_peg = fwd_pe if (fwd_pe and fwd_pe > 0) else pe_ttm
        if pe_for_peg and pe_for_peg > 0 and eps_cagr and eps_cagr > 1.0:
            peg = safe_round(pe_for_peg / eps_cagr, 2, cap=50)

        # Altman Z-Score
        altman_z = None
        assets_m = f.get("_assets_m")
        liab_m = f.get("_liab_m")
        wc_m = f.get("_wc_m")
        re_m = f.get("_re_m")
        if (
            assets_m and assets_m > 0
            and liab_m and liab_m > 0
            and wc_m is not None
            and re_m is not None
            and ebit_m is not None
            and rev_m is not None
        ):
            altman_z = safe_round(
                1.2 * (wc_m / assets_m)
                + 1.4 * (re_m / assets_m)
                + 3.3 * (ebit_m / assets_m)
                + 0.6 * (mcap_m / liab_m)
                + 1.0 * (rev_m / assets_m),
                2,
                cap=100,
            )

        hi52 = yq.get("high52w")
        lo52 = yq.get("low52w")
        pct_from_lo = ((price - lo52) / lo52 * 100.0) if (lo52 and lo52 > 0) else None
        pct_from_hi = ((price - hi52) / hi52 * 100.0) if (hi52 and hi52 > 0) else None

        div_yield = yq.get("divYieldPct")
        if div_yield is None and div_m is not None and mcap_m > 0:
            div_yield = div_m / mcap_m * 100.0

        row = {
            **{k: v for k, v in f.items() if not k.startswith("_")},
            "ticker": sym,
            "cik": info["cik"],
            "name": yq.get("shortName") or info["name"],
            "exchange": info["exchange"],
            "sector": sector,
            "industry": industry,
            "country": "United States",
            "price": safe_round(price, 2, cap=1e7),
            "market_cap_m": safe_round(mcap_m, 2, cap=1e8),
            "enterprise_value_m": safe_round(ev_m, 2, cap=1e8),
            "pe_ttm": safe_round(pe_ttm, 2, cap=2000),
            "forward_pe": safe_round(fwd_pe, 2, cap=1000),
            "peg_ratio": peg,
            "pe_3y_avg": pe_3y_avg,
            "pe_vs_3y_avg_pct": pe_vs_3y_pct,
            "pb_ratio": safe_round(pb, 2, cap=500),
            "ps_ratio": safe_round(mcap_m / rev_m, 2, cap=500) if (rev_m and rev_m > 0) else None,
            "p_fcf": safe_round(mcap_m / fcf_m, 2, cap=2000) if (fcf_m and fcf_m > 0) else None,
            "ev_ebitda": safe_round(ev_m / ebitda_m, 2, cap=500) if (ebitda_m and ebitda_m > 0) else None,
            "ev_ebit": safe_round(ev_m / ebit_m, 2, cap=500) if (ebit_m and ebit_m > 0) else None,
            "ev_revenue": safe_round(ev_m / rev_m, 2, cap=500) if (rev_m and rev_m > 0) else None,
            "fcf_yield": safe_round(fcf_m / mcap_m * 100.0, 2, cap=200) if (fcf_m is not None and mcap_m > 0) else None,
            "earnings_yield": safe_round(net_m / mcap_m * 100.0, 2, cap=200) if (net_m is not None and mcap_m > 0) else None,
            "dividend_yield": safe_round(div_yield, 2, cap=50),
            "altman_z": altman_z,
            "return_1m": safe_round(yq.get("return1m"), 2, cap=1000),
            "return_3m": safe_round(yq.get("return3m"), 2, cap=1000),
            "return_6m": safe_round(yq.get("return6m"), 2, cap=2000),
            "return_1y": safe_round(yq.get("return1y"), 2, cap=5000),
            "high_52w": safe_round(hi52, 2, cap=1e7),
            "low_52w": safe_round(lo52, 2, cap=1e7),
            "pct_from_52w_low": safe_round(pct_from_lo, 2, cap=5000),
            "pct_from_52w_high": safe_round(pct_from_hi, 2, cap=100),
            "beta": None,
            "analyst_target": None,
            "upside_to_target_pct": None,
        }
        rows.append(row)

    rows.sort(key=lambda x: -(x.get("market_cap_m") or 0))
    OUT_JSON.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    sql_files = write_sql_batches(rows, batch_size=400)
    print(
        f"[done] Built {len(rows)} US stocks -> {OUT_JSON} & {len(sql_files)} SQL batches in {SQL_DIR} (total {time.time() - t0:.1f}s)"
    )


if __name__ == "__main__":
    main()
