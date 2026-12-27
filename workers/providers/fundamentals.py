"""
Fundamentals & Quote provider with adapter pattern:
- Default: FreeFundamentalsProvider (SEC EDGAR Company Facts + Yahoo Finance)
- Drop-in upgrade: FmpFundamentalsProvider (set FUNDAMENTALS_PROVIDER=fmp + FMP_API_KEY)
"""

from __future__ import annotations
import os
import time
from datetime import datetime, timezone
from typing import Any
from providers.http_util import http_get_json


SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
SEC_FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"


class BaseFundamentalsProvider:
    name = "base"

    def fetch_metrics(self, ticker: str) -> dict[str, Any]:
        raise NotImplementedError


class FreeFundamentalsProvider(BaseFundamentalsProvider):
    """Combines Yahoo Finance quotes (yfinance if installed, else Yahoo chart API) + SEC EDGAR XBRL facts."""

    name = "free"

    def __init__(self):
        self.sec_user_agent = os.getenv(
            "SEC_USER_AGENT", "TaminStockDashboard research@tamin.local"
        )
        self._cik_map: dict[str, str] | None = None

    def _get_cik_map(self) -> dict[str, str]:
        if self._cik_map is not None:
            return self._cik_map
        try:
            data = http_get_json(
                SEC_TICKERS_URL,
                headers={"User-Agent": self.sec_user_agent},
                timeout=15,
            )
            self._cik_map = {
                v["ticker"].upper(): str(v["cik_str"]).zfill(10)
                for v in data.values()
                if "ticker" in v and "cik_str" in v
            }
        except Exception:
            self._cik_map = {}
        return self._cik_map

    def _sec_latest_value(
        self, facts_root: dict, taxonomy: str, tags: list[str], unit: str = "USD", forms: tuple[str, ...] = ("10-K", "20-F")
    ) -> float | None:
        section = facts_root.get(taxonomy, {})
        for tag in tags:
            node = section.get(tag)
            if not node:
                continue
            rows = node.get("units", {}).get(unit, [])
            filtered = [
                x for x in rows
                if (not forms or x.get("form") in forms)
                and x.get("val") is not None
                and x.get("end")
            ]
            if not filtered:
                continue
            filtered.sort(key=lambda x: (x.get("end", ""), x.get("filed", "")), reverse=True)
            return float(filtered[0]["val"])
        return None

    def _sec_fundamentals(self, ticker: str) -> dict[str, float | None]:
        cik = self._get_cik_map().get(ticker.upper())
        if not cik:
            return {}
        try:
            time.sleep(0.12)
            payload = http_get_json(
                SEC_FACTS_URL.format(cik=cik),
                headers={"User-Agent": self.sec_user_agent},
                timeout=15,
            )
            facts = payload.get("facts", {})
            if not facts:
                return {}

            rev = self._sec_latest_value(
                facts, "us-gaap",
                ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"],
            )
            ebit = self._sec_latest_value(facts, "us-gaap", ["OperatingIncomeLoss"])
            net_inc = self._sec_latest_value(facts, "us-gaap", ["NetIncomeLoss"])
            pretax = self._sec_latest_value(
                facts, "us-gaap",
                [
                    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
                    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
                ],
            )
            tax_exp = self._sec_latest_value(facts, "us-gaap", ["IncomeTaxExpenseBenefit"])
            equity = self._sec_latest_value(
                facts, "us-gaap",
                ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
            )
            debt = self._sec_latest_value(
                facts, "us-gaap",
                ["LongTermDebtNoncurrent", "LongTermDebt", "LongTermDebtAndCapitalLeaseObligations"],
            ) or 0.0
            cash = self._sec_latest_value(
                facts, "us-gaap",
                ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsAndShortTermInvestments"],
            ) or 0.0
            ocf = self._sec_latest_value(facts, "us-gaap", ["NetCashProvidedByUsedInOperatingActivities"])
            capex = self._sec_latest_value(
                facts, "us-gaap",
                ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
            )
            shares = self._sec_latest_value(
                facts, "dei", ["EntityCommonStockSharesOutstanding"], unit="shares", forms=("10-Q", "10-K")
            ) or self._sec_latest_value(
                facts, "us-gaap", ["CommonStockSharesOutstanding", "WeightedAverageNumberOfDilutedSharesOutstanding"],
                unit="shares", forms=("10-Q", "10-K")
            )

            eff_tax = 0.21
            if pretax and pretax > 0 and tax_exp is not None:
                raw_tax = tax_exp / pretax
                if 0.0 <= raw_tax <= 0.45:
                    eff_tax = raw_tax

            roic = None
            if ebit is not None and equity is not None:
                invested_capital = equity + debt - cash
                if invested_capital > 0:
                    nopat = ebit * (1.0 - eff_tax)
                    roic = round((nopat / invested_capital) * 100.0, 2)

            fcf = (ocf - abs(capex)) if (ocf is not None and capex is not None) else None
            op_margin = round((ebit / rev) * 100.0, 2) if (ebit is not None and rev and rev > 0) else None

            return {
                "roic": roic,
                "fcf": fcf,
                "ebit": ebit,
                "net_income": net_inc,
                "debt": debt,
                "cash": cash,
                "shares": shares,
                "operating_margin": op_margin,
            }
        except Exception:
            return {}

    def fetch_metrics(self, ticker: str) -> dict[str, Any]:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        result: dict[str, Any] = {
            "ticker": ticker.upper(),
            "as_of_date": today,
            "price": None,
            "change_pct": None,
            "market_cap": None,
            "roic": None,
            "fcf_yield": None,
            "forward_pe": None,
            "trailing_pe": None,
            "ev_ebit": None,
            "gross_margin": None,
            "operating_margin": None,
            "high_52w": None,
            "low_52w": None,
            "history_json": [],
            "data_source": "sec+yahoo",
        }

        used_yf = False
        try:
            import yfinance as yf  # type: ignore

            t = yf.Ticker(ticker)
            info = t.info or {}
            price = info.get("currentPrice") or info.get("regularMarketPrice")
            prev = info.get("previousClose") or info.get("regularMarketPreviousClose")
            if price is not None:
                result["price"] = round(float(price), 2)
                if prev:
                    result["change_pct"] = round(((float(price) - float(prev)) / float(prev)) * 100.0, 2)
            result["market_cap"] = info.get("marketCap")
            if info.get("forwardPE") is not None:
                result["forward_pe"] = round(float(info["forwardPE"]), 2)
            if info.get("trailingPE") is not None:
                result["trailing_pe"] = round(float(info["trailingPE"]), 2)
            if info.get("grossMargins") is not None:
                result["gross_margin"] = round(float(info["grossMargins"]) * 100.0, 2)
            if info.get("operatingMargins") is not None:
                result["operating_margin"] = round(float(info["operatingMargins"]) * 100.0, 2)
            if info.get("fiftyTwoWeekHigh") is not None:
                result["high_52w"] = round(float(info["fiftyTwoWeekHigh"]), 2)
            if info.get("fiftyTwoWeekLow") is not None:
                result["low_52w"] = round(float(info["fiftyTwoWeekLow"]), 2)
            fcf_yf = info.get("freeCashflow")
            mcap = info.get("marketCap")
            if fcf_yf is not None and mcap and mcap > 0:
                result["fcf_yield"] = round((float(fcf_yf) / float(mcap)) * 100.0, 2)
            used_yf = True
            result["data_source"] = "sec+yfinance"
        except Exception:
            pass

        if not used_yf or result["price"] is None:
            try:
                data = http_get_json(
                    f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range=5d&interval=1d",
                    headers={"User-Agent": "Mozilla/5.0"},
                    timeout=10,
                )
                meta = data["chart"]["result"][0]["meta"]
                price = meta.get("regularMarketPrice")
                prev = meta.get("chartPreviousClose") or meta.get("previousClose")
                if price is not None:
                    result["price"] = round(float(price), 2)
                    if prev:
                        result["change_pct"] = round(((price - prev) / prev) * 100.0, 2)
                if meta.get("fiftyTwoWeekHigh") is not None:
                    result["high_52w"] = round(float(meta["fiftyTwoWeekHigh"]), 2)
                if meta.get("fiftyTwoWeekLow") is not None:
                    result["low_52w"] = round(float(meta["fiftyTwoWeekLow"]), 2)
            except Exception:
                pass

        sec = self._sec_fundamentals(ticker)
        if sec.get("roic") is not None:
            result["roic"] = sec["roic"]
        if result["operating_margin"] is None and sec.get("operating_margin") is not None:
            result["operating_margin"] = sec["operating_margin"]

        # Estimate market cap from SEC shares * price when yfinance isn't installed
        if result["market_cap"] is None and result["price"] and sec.get("shares"):
            result["market_cap"] = round(result["price"] * sec["shares"], 2)

        mcap = result["market_cap"]
        if result["fcf_yield"] is None and sec.get("fcf") is not None and mcap and mcap > 0:
            result["fcf_yield"] = round((sec["fcf"] / float(mcap)) * 100.0, 2)

        if result["trailing_pe"] is None and sec.get("net_income") and sec["net_income"] > 0 and mcap:
            result["trailing_pe"] = round(float(mcap) / sec["net_income"], 2)

        if result["ev_ebit"] is None and sec.get("ebit") and sec["ebit"] > 0 and mcap:
            ev = float(mcap) + (sec.get("debt") or 0.0) - (sec.get("cash") or 0.0)
            if ev > 0:
                result["ev_ebit"] = round(ev / sec["ebit"], 2)

        return result


class FmpFundamentalsProvider(BaseFundamentalsProvider):
    """Drop-in paid adapter for Financial Modeling Prep Starter/Premium API."""

    name = "fmp"

    def __init__(self):
        self.api_key = os.getenv("FMP_API_KEY", "")

    def fetch_metrics(self, ticker: str) -> dict[str, Any]:
        if not self.api_key:
            raise ValueError("FMP_API_KEY is required when FUNDAMENTALS_PROVIDER=fmp")
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        base = "https://financialmodelingprep.com/stable"
        q = http_get_json(f"{base}/quote?symbol={ticker}&apikey={self.api_key}", timeout=10)
        km = http_get_json(f"{base}/key-metrics-ttm?symbol={ticker}&apikey={self.api_key}", timeout=10)
        quote = q[0] if isinstance(q, list) and q else {}
        metrics = km[0] if isinstance(km, list) and km else {}
        return {
            "ticker": ticker.upper(),
            "as_of_date": today,
            "price": quote.get("price"),
            "change_pct": quote.get("changesPercentage"),
            "market_cap": quote.get("marketCap"),
            "roic": round(metrics["returnOnInvestedCapitalTTM"] * 100, 2)
            if metrics.get("returnOnInvestedCapitalTTM") is not None
            else None,
            "fcf_yield": round(metrics["freeCashFlowYieldTTM"] * 100, 2)
            if metrics.get("freeCashFlowYieldTTM") is not None
            else None,
            "forward_pe": quote.get("pe"),
            "trailing_pe": quote.get("pe"),
            "ev_ebit": metrics.get("evToOperatingCashFlowTTM"),
            "gross_margin": None,
            "operating_margin": None,
            "high_52w": quote.get("yearHigh"),
            "low_52w": quote.get("yearLow"),
            "history_json": [],
            "data_source": "fmp",
        }


def get_fundamentals_provider() -> BaseFundamentalsProvider:
    mode = os.getenv("FUNDAMENTALS_PROVIDER", "free").lower()
    if mode == "fmp" and os.getenv("FMP_API_KEY"):
        return FmpFundamentalsProvider()
    return FreeFundamentalsProvider()
