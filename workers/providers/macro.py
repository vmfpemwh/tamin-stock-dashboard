"""
Macro data provider: CNN Fear & Greed Index + VIX + S&P 500 + US 10Y yield.
Uses CNN graphdata (includes F&G, VIX, S&P 500) + FRED official CSV (US 10Y & VIX fallback).
Zero third-party packages required.
"""

from __future__ import annotations
from datetime import datetime, timezone
from typing import Any
from providers.http_util import http_get_bytes, http_get_json


CNN_FG_URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
FRED_CSV_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://edition.cnn.com/markets/fear-and-greed",
}


def _last_two_from_cnn_series(series: dict | None) -> tuple[float | None, float | None]:
    if not isinstance(series, dict):
        return (None, None)
    pts = series.get("data") or []
    vals = [float(p["y"]) for p in pts if isinstance(p, dict) and p.get("y") is not None]
    if not vals:
        return (None, None)
    latest = round(vals[-1], 2)
    chg = None
    if len(vals) >= 2 and vals[-2]:
        chg = round(((vals[-1] - vals[-2]) / vals[-2]) * 100.0, 2)
    return (latest, chg)


def _fetch_fred_latest(series: str) -> tuple[float | None, float | None]:
    try:
        raw = http_get_bytes(
            FRED_CSV_URL.format(series=series),
            headers={"User-Agent": HEADERS["User-Agent"]},
            timeout=10,
        ).decode("utf-8")
        vals = []
        for line in raw.splitlines()[1:]:
            parts = line.strip().split(",")
            if len(parts) == 2 and parts[1] not in ("", "."):
                try:
                    vals.append(float(parts[1]))
                except ValueError:
                    pass
        if not vals:
            return (None, None)
        latest = round(vals[-1], 2)
        chg = None
        if len(vals) >= 2 and vals[-2]:
            chg = round(((vals[-1] - vals[-2]) / vals[-2]) * 100.0, 2)
        return (latest, chg)
    except Exception:
        return (None, None)


def fetch_macro_snapshot() -> dict[str, Any]:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    snapshot: dict[str, Any] = {
        "as_of_date": today,
        "fear_greed_score": None,
        "fear_greed_rating": None,
        "fear_greed_prev_week": None,
        "vix_close": None,
        "vix_change_pct": None,
        "sp500_close": None,
        "sp500_change_pct": None,
        "us10y_yield": None,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }

    try:
        payload = http_get_json(CNN_FG_URL, headers=HEADERS, timeout=12)
        fg = payload.get("fear_and_greed", {})
        if fg.get("score") is not None:
            snapshot["fear_greed_score"] = round(float(fg["score"]), 1)
        snapshot["fear_greed_rating"] = fg.get("rating")
        if fg.get("previous_1_week") is not None:
            snapshot["fear_greed_prev_week"] = round(float(fg["previous_1_week"]), 1)

        vix, vix_chg = _last_two_from_cnn_series(payload.get("market_volatility_vix"))
        spx, spx_chg = _last_two_from_cnn_series(payload.get("market_momentum_sp500"))
        snapshot["vix_close"] = vix
        snapshot["vix_change_pct"] = vix_chg
        snapshot["sp500_close"] = spx
        snapshot["sp500_change_pct"] = spx_chg
    except Exception as exc:
        snapshot["fear_greed_error"] = str(exc)

    if snapshot["vix_close"] is None:
        vix, vix_chg = _fetch_fred_latest("VIXCLS")
        snapshot["vix_close"] = vix
        snapshot["vix_change_pct"] = vix_chg

    if snapshot["sp500_close"] is None:
        spx, spx_chg = _fetch_fred_latest("SP500")
        snapshot["sp500_close"] = spx
        snapshot["sp500_change_pct"] = spx_chg

    tnx, _ = _fetch_fred_latest("DGS10")
    snapshot["us10y_yield"] = tnx

    return snapshot
