import { NextResponse } from "next/server";
import { getDashboardData, upsertStock } from "@/lib/store";

export async function GET() {
  const data = await getDashboardData();
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (!body.ticker || typeof body.ticker !== "string") {
      return NextResponse.json({ error: "Ticker is required" }, { status: 400 });
    }
    const created = await upsertStock(body);
    return NextResponse.json({ stock: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create stock" },
      { status: 500 }
    );
  }
}
