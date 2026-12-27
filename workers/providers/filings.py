"""
SEC EDGAR 10-Q / 10-K / 8-K watcher + Claude thesis-comparison summarizer (Phase 3 ready).
Compares newly filed quarterly reports or uploaded earnings call transcripts strictly
against the user's Trust / Worry / Watch items and Open Questions.
"""

from __future__ import annotations
import json
import os
import time
from typing import Any
import requests


SEC_SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK{cik}.json"


def fetch_recent_sec_filings(
    ticker: str, cik: str, forms: tuple[str, ...] = ("10-Q", "10-K", "8-K"), limit: int = 5
) -> list[dict[str, Any]]:
    ua = os.getenv("SEC_USER_AGENT", "TaminStockDashboard research@tamin.local")
    time.sleep(0.12)
    r = requests.get(
        SEC_SUBMISSIONS_URL.format(cik=cik.zfill(10)),
        headers={"User-Agent": ua},
        timeout=15,
    )
    if r.status_code != 200:
        return []
    recent = r.json().get("filings", {}).get("recent", {})
    out = []
    form_list = recent.get("form", [])
    dates = recent.get("filingDate", [])
    accessions = recent.get("accessionNumber", [])
    primary_docs = recent.get("primaryDocument", [])
    report_dates = recent.get("reportDate", [])

    cik_num = str(int(cik))
    for i, form in enumerate(form_list):
        if form not in forms:
            continue
        acc = accessions[i].replace("-", "")
        doc = primary_docs[i]
        url = f"https://www.sec.gov/Archives/edgar/data/{cik_num}/{acc}/{doc}"
        out.append(
            {
                "ticker": ticker.upper(),
                "doc_type": form,
                "filed_date": dates[i],
                "report_date": report_dates[i] if i < len(report_dates) else dates[i],
                "source_url": url,
            }
        )
        if len(out) >= limit:
            break
    return out


def summarize_against_thesis_claude(
    ticker: str,
    period: str,
    doc_type: str,
    document_text: str,
    thesis_json: dict[str, Any],
    open_questions: list[dict[str, Any]],
) -> dict[str, Any]:
    """Use Claude API to compare filing/transcript strictly against Fred's thesis."""
    api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        raise ValueError("ANTHROPIC_API_KEY is not configured")

    import anthropic  # type: ignore

    client = anthropic.Anthropic(api_key=api_key)
    model = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5")

    system_prompt = (
        "당신은 가치투자자의 분기 공시·어닝콜 분석 비서입니다. "
        "원문에 없는 숫자를 추정하지 말고, 일회성 항목과 반복 영업 실적을 반드시 구분하세요. "
        "em dash와 en dash를 쓰지 말고, 매수/매도 추천 표현을 절대 쓰지 마세요. "
        "반드시 JSON 형식으로만 답하세요."
    )

    user_prompt = f"""
종목: {ticker} ({period} {doc_type})

[투자자의 기존 투자논거 (Trust / Worry / Watch)]
{json.dumps(thesis_json, ensure_ascii=False, indent=2)}

[미해결 질문 (Open Questions)]
{json.dumps(open_questions, ensure_ascii=False, indent=2)}

[신규 원문 발췌]
{document_text[:45000]}

위 원문을 투자자의 기존 논거와 대조해 아래 JSON 스키마로 핵심 사실만 정리하세요:
{{
  "core_summary_md": "핵심 사실 3~5줄 마크다운 요약 (일회성 항목 분리 포함)",
  "thesis_impact_json": {{
    "verdict": "유지 | 강화 | 주의 | 훼손 중 하나",
    "trust_checks": [{{"item": "기존 Trust 항목", "status": "유지|강화|훼손|언급없음", "evidence": "원문 근거"}}],
    "worry_checks": [{{"item": "기존 Worry 항목", "status": "완화|유지|악화|언급없음", "evidence": "원문 근거"}}],
    "watch_triggers": [{{"item": "기존 Watch 항목", "triggered": false, "detail": "관찰 수치/사실"}}],
    "question_updates": [{{"question": "기존 질문", "answered": false, "note": "경영진 답변 또는 회피 여부"}}],
    "one_off_items": ["일회성 항목이 있으면 구체적으로 기재, 없으면 빈 배열"]
  }}
}}
"""

    msg = client.messages.create(
        model=model,
        max_tokens=2000,
        system=system_prompt,
        messages=[{"role": "user", "content": user_prompt}],
    )
    raw_text = msg.content[0].text.strip()
    if raw_text.startswith("```"):
        raw_text = raw_text.split("```")[1]
        if raw_text.startswith("json"):
            raw_text = raw_text[4:]
    return json.loads(raw_text.strip())
