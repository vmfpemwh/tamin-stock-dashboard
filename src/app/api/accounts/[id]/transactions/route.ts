import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 연결이 필요합니다." }, { status: 400 });
  }
  const body = (await req.json()) as {
    transactions?: Array<{
      external_tx_id: string;
      ticker: string;
      tx_type: "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER";
      trade_date: string;
      units: number;
      price: number | null;
      amount: number | null;
      fee: number;
      description: string;
    }>;
  };
  const items = Array.isArray(body.transactions) ? body.transactions : [];
  if (items.length === 0) {
    return NextResponse.json({ error: "거래내역이 비어 있습니다." }, { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const rows = items.map((t) => ({
    account_id: id,
    external_tx_id: t.external_tx_id,
    ticker: t.ticker.toUpperCase(),
    tx_type: t.tx_type,
    trade_date: t.trade_date,
    units: t.units,
    price: t.price,
    amount: t.amount,
    fee: t.fee ?? 0,
    description: t.description ?? "",
    source: "csv",
  }));

  const dedup = Array.from(
    new Map(rows.map((r) => [r.external_tx_id, r])).values()
  );
  const { error } = await sb
    .from("account_transactions")
    .upsert(dedup, { onConflict: "account_id,external_tx_id" });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, count: dedup.length });
}
