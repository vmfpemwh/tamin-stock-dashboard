"""
News & SEC 8-K provider (stdlib urllib, zero required packages):
- Uses Finnhub free API when FINNHUB_API_KEY is present
- Falls back cleanly to Yahoo Finance RSS
"""

from __future__ import annotations
import os
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any
from providers.http_util import http_get_bytes, http_get_json


FINNHUB_NEWS_URL = "https://finnhub.io/api/v1/company-news"
YAHOO_RSS_URL = "https://feeds.finance.yahoo.com/rss/2.0/headline?s={ticker}&region=US&lang=en-US"


def fetch_ticker_news(ticker: str, limit: int = 8) -> list[dict[str, Any]]:
    api_key = os.getenv("FINNHUB_API_KEY", "").strip()
    if api_key:
        items = _fetch_finnhub_news(ticker, api_key, limit)
        if items:
            return items
    return _fetch_yahoo_rss(ticker, limit)


def _fetch_finnhub_news(ticker: str, api_key: str, limit: int) -> list[dict[str, Any]]:
    try:
        to_dt = datetime.now(timezone.utc)
        from_dt = to_dt - timedelta(days=21)
        qs = urllib.parse.urlencode(
            {
                "symbol": ticker.upper(),
                "from": from_dt.strftime("%Y-%m-%d"),
                "to": to_dt.strftime("%Y-%m-%d"),
                "token": api_key,
            }
        )
        rows = http_get_json(f"{FINNHUB_NEWS_URL}?{qs}", timeout=10)
        out = []
        for item in rows[:limit]:
            ts = item.get("datetime")
            pub = (
                datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
                if ts
                else datetime.now(timezone.utc).isoformat()
            )
            out.append(
                {
                    "ticker": ticker.upper(),
                    "title": item.get("headline", "").strip(),
                    "summary": (item.get("summary") or "").strip()[:320],
                    "source": item.get("source") or "Finnhub",
                    "url": item.get("url", ""),
                    "category": "news",
                    "published_at": pub,
                }
            )
        return [x for x in out if x["title"] and x["url"]]
    except Exception:
        return []


def _fetch_yahoo_rss(ticker: str, limit: int) -> list[dict[str, Any]]:
    try:
        raw = http_get_bytes(
            YAHOO_RSS_URL.format(ticker=ticker.upper()),
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=10,
        )
        root = ET.fromstring(raw)
        out = []
        for item in root.findall(".//item")[:limit]:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            desc = (item.findtext("description") or "").strip()
            pub_raw = item.findtext("pubDate") or ""
            try:
                pub = parsedate_to_datetime(pub_raw).astimezone(timezone.utc).isoformat()
            except Exception:
                pub = datetime.now(timezone.utc).isoformat()
            if title and link:
                out.append(
                    {
                        "ticker": ticker.upper(),
                        "title": title,
                        "summary": desc[:320],
                        "source": "Yahoo Finance",
                        "url": link,
                        "category": "news",
                        "published_at": pub,
                    }
                )
        return out
    except Exception:
        return []
