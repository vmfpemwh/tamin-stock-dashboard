import { NextResponse } from "next/server";
import { saveAccountHoldings } from "@/lib/store";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (!Array.isArray(body.holdings)) {
      return NextResponse.json(
        { error: "holdings array is required" },
        { status: 400 }
      );
    }
    const holdings = await saveAccountHoldings(id, body.holdings);
    return NextResponse.json({ holdings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "보유종목 반영 실패" },
      { status: 500 }
    );
  }
}
