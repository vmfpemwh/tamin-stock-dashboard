#!/usr/bin/env python3
"""
Daily sync runner:
1. Fetches Macro (CNN Fear & Greed, VIX, S&P500, US10Y)
2. Fetches Fundamentals (ROIC, FCF Yield, Forward P/E, Price) for active stocks
3. Fetches latest News (Finnhub or Yahoo RSS) for Holding & In Research stocks
4. Writes to local data/live-cache.json AND upserts to Supabase if configured.
"""

from __future__ import annotations
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "workers"))

from providers.macro import fetch_macro_snapshot
from providers.fundamentals import get_fundamentals_provider
from providers.news import fetch_ticker_news

DATA_DIR = ROOT / "data"
SEED_PATH = DATA_DIR / "notion-seed.json"
CACHE_PATH = DATA_DIR / "live-cache.json"


def sync_to_supabase(macro: dict, metrics_map: dict, news_list: list) -> None:
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        return
    try:
        from supabase import create_client  # type: ignore

        sb = create_client(url, key)
        # Upsert macro
        macro_row = {
            k: v
            for k, v in macro.items()
            if k in {
                "as_of_date", "fear_greed_score", "fear_greed_rating",
                "fear_greed_prev_week", "vix_close", "vix_change_pct",
                "sp500_close", "sp500_change_pct", "us10y_yield",
            }
        }
        sb.table("macro_snapshots").upsert(macro_row, on_conflict="as_of_date").execute()

        # Map ticker -> stock_id
        stocks = sb.table("stocks").select("id,ticker").execute().data or []
        id_map = {s["ticker"].upper(): s["id"] for s in stocks}

        for ticker, m in metrics_map.items():
            sid = id_map.get(ticker.upper())
            if not sid:
                continue
            row = {k: v for k, v in m.items() if k != "ticker"}
            row["stock_id"] = sid
            sb.table("financial_snapshots").upsert(
                row, on_conflict="stock_id,as_of_date"
            ).execute()

        for n in news_list:
            sid = id_map.get(n["ticker"].upper())
            row = dict(n)
            if sid:
                row["stock_id"] = sid
            try:
                sb.table("stock_news").upsert(row, on_conflict="url").execute()
            except Exception:
                pass
        print("Synced macro, fundamentals, and news to Supabase.")
    except Exception as exc:
        print(f"[warn] Supabase sync skipped/failed: {exc}")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "active"
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    stocks = seed.get("stocks", [])

    if mode == "macro":
        targets = []
    elif mode == "all":
        targets = [s["ticker"] for s in stocks]
    else:
        # Holding + In Research + top Priority 5 watchlist (fast daily default)
        targets = [
            s["ticker"]
            for s in stocks
            if s["status"] in ("Holding", "In Research")
            or (s.get("research_priority") or 0) >= 5
        ]

    print(f"[1/3] Fetching macro snapshot...")
    macro = fetch_macro_snapshot()
    print(f"      CNN F&G={macro.get('fear_greed_score')} ({macro.get('fear_greed_rating')}), VIX={macro.get('vix_close')}")

    print(f"[2/3] Fetching fundamentals for {len(targets)} tickers...")
    provider = get_fundamentals_provider()
    existing_cache = {}
    if CACHE_PATH.exists():
        try:
            existing_cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            existing_cache = {}

    metrics_map = dict(existing_cache.get("metrics", {}))
    for tk in targets:
        m = provider.fetch_metrics(tk)
        metrics_map[tk] = m
        print(
            f"      {tk:6s} price={m.get('price')} ROIC={m.get('roic')}% "
            f"FCF_Y={m.get('fcf_yield')}% FwdPE={m.get('forward_pe')}"
        )

    if mode == "macro":
        news_list = existing_cache.get("news", [])
        print(f"[3/3] Keeping {len(news_list)} cached news items.")
    else:
        print(f"[3/3] Fetching news for Holding & In Research stocks...")
        news_targets = [
            s["ticker"] for s in stocks if s["status"] in ("Holding", "In Research")
        ]
        news_list = []
        for tk in news_targets:
            news_list.extend(fetch_ticker_news(tk, limit=5))
        news_list.sort(key=lambda x: x.get("published_at", ""), reverse=True)
        print(f"      Collected {len(news_list)} news items.")

    cache_payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "macro": macro,
        "metrics": metrics_map,
        "news": news_list,
    }
    CACHE_PATH.write_text(
        json.dumps(cache_payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"Saved local cache to {CACHE_PATH}")

    sync_to_supabase(macro, metrics_map, news_list)


if __name__ == "__main__":
    main()
