import { NextResponse } from "next/server";
import { addQuarterlyUpdate, getStockByTicker } from "@/lib/store";
import { ThesisImpact } from "@/lib/types";

async function analyzeWithClaude(params: {
  ticker: string;
  period: string;
  docType: string;
  rawText: string;
  thesis: unknown;
  questions: unknown;
}): Promise<{ core_summary_md: string; thesis_impact_json: ThesisImpact }> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY 미설정");
  }
  const model = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";

  const prompt = `종목: ${params.ticker} (${params.period} ${params.docType})

[투자자 기존 투자논거]
${JSON.stringify(params.thesis, null, 2)}

[미해결 질문]
${JSON.stringify(params.questions, null, 2)}

[신규 자료 원문]
${params.rawText.slice(0, 45000)}

원문에 없는 숫자는 추정하지 말고, 일회성 항목과 반복 영업 실적을 구분하세요. 매수/매도 추천 표현과 em dash/en dash는 쓰지 마세요.
반드시 아래 JSON 형식으로만 답하세요:
{
  "core_summary_md": "핵심 사실 3~5줄 마크다운 요약",
  "thesis_impact_json": {
    "verdict": "유지 | 강화 | 주의 | 훼손",
    "trust_checks": [{"item": "...", "status": "유지|강화|훼손|언급없음", "evidence": "..."}],
    "worry_checks": [{"item": "...", "status": "완화|유지|악화|언급없음", "evidence": "..."}],
    "watch_triggers": [{"item": "...", "triggered": false, "detail": "..."}],
    "question_updates": [{"question": "...", "answered": false, "note": "..."}],
    "one_off_items": ["일회성 항목이 있으면 기재"]
  }
}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Claude API 오류: ${res.status} ${errText}`);
  }
  const data = await res.json();
  let raw = String(data.content?.[0]?.text ?? "").trim();
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  return JSON.parse(raw);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  try {
    const { ticker } = await context.params;
    const body = await request.json();
    const {
      period,
      doc_type = "earnings_call",
      filed_date = new Date().toISOString().slice(0, 10),
      source_url = "",
      raw_text = "",
      core_summary_md = "",
      run_ai = false,
    } = body;

    if (!period) {
      return NextResponse.json(
        { error: "분기(예: 2026 Q3)를 입력해 주세요." },
        { status: 400 }
      );
    }

    let summaryMd = core_summary_md;
    let thesisImpact: ThesisImpact = body.thesis_impact_json ?? {
      verdict: "유지",
      trust_checks: [],
      worry_checks: [],
      watch_triggers: [],
      question_updates: [],
      one_off_items: [],
    };

    if (run_ai && raw_text) {
      const { stock } = await getStockByTicker(ticker);
      const ai = await analyzeWithClaude({
        ticker: ticker.toUpperCase(),
        period,
        docType: doc_type,
        rawText: raw_text,
        thesis: stock?.thesis_json ?? {},
        questions: stock?.questions ?? [],
      });
      summaryMd = ai.core_summary_md;
      thesisImpact = ai.thesis_impact_json;
    }

    const saved = await addQuarterlyUpdate({
      ticker: ticker.toUpperCase(),
      period,
      doc_type,
      filed_date,
      source_url,
      core_summary_md: summaryMd || raw_text.slice(0, 800),
      thesis_impact_json: thesisImpact,
      is_read: true,
    });

    return NextResponse.json({ update: saved }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "분기 업데이트 저장 실패" },
      { status: 500 }
    );
  }
}
