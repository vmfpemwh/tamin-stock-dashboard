import { NextResponse } from "next/server";
import { getStockByTicker, upsertStock } from "@/lib/store";

export async function GET(
  _req: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await context.params;
  const result = await getStockByTicker(ticker);
  if (!result.stock) {
    return NextResponse.json({ error: "Stock not found" }, { status: 404 });
  }
  return NextResponse.json(result);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ ticker: string }> }
) {
  try {
    const { ticker } = await context.params;
    const body = await request.json();
    const updated = await upsertStock({ ...body, ticker });
    return NextResponse.json({ stock: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update stock" },
      { status: 500 }
    );
  }
}
