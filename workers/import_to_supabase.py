#!/usr/bin/env python3
"""
One-time migration script: pushes cleaned data/notion-seed.json (82 stocks,
todos, questions, thesis, notes) and data/live-cache.json into Supabase.
"""

from __future__ import annotations
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED_PATH = ROOT / "data" / "notion-seed.json"
CACHE_PATH = ROOT / "data" / "live-cache.json"


def main():
    url = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        print("Error: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.")
        sys.exit(1)

    from supabase import create_client  # type: ignore

    sb = create_client(url, key)
    seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    stocks = seed["stocks"]
    print(f"Importing {len(stocks)} stocks into Supabase...")

    for s in stocks:
        row = {
            "ticker": s["ticker"],
            "name": s["name"],
            "status": s["status"],
            "research_priority": s.get("research_priority"),
            "circle_of_competence": s.get("circle_of_competence"),
            "industry": s.get("industry") or None,
            "country": s.get("country") or "US",
            "tags": s.get("tags") or [],
            "one_liner": s.get("one_liner") or None,
            "reference_links": s.get("reference_links") or None,
            "thesis_json": s.get("thesis_json") or {},
            "research_notes_md": s.get("research_notes_md") or "",
            "target_price": s.get("target_price"),
            "target_weight_pct": s.get("target_weight_pct"),
            "notion_url": s.get("notion_url") or None,
        }
        res = sb.table("stocks").upsert(row, on_conflict="ticker").execute()
        stock_id = res.data[0]["id"]

        # Import todos only if table currently empty for this stock
        existing_todos = sb.table("stock_todos").select("id").eq("stock_id", stock_id).execute().data
        if not existing_todos and s.get("todos"):
            sb.table("stock_todos").insert(
                [
                    {
                        "stock_id": stock_id,
                        "title": td["title"],
                        "is_done": bool(td.get("is_done", False)),
                        "category": td.get("category", "Research"),
                    }
                    for td in s["todos"]
                ]
            ).execute()

        existing_qs = sb.table("stock_questions").select("id").eq("stock_id", stock_id).execute().data
        if not existing_qs and s.get("questions"):
            sb.table("stock_questions").insert(
                [
                    {
                        "stock_id": stock_id,
                        "question": q["question"],
                        "status": q.get("status", "open"),
                        "latest_answer": q.get("latest_answer") or None,
                        "source_quarter": q.get("source_quarter") or None,
                    }
                    for q in s["questions"]
                ]
            ).execute()

    print("Notion stocks import completed!")


if __name__ == "__main__":
    main()
