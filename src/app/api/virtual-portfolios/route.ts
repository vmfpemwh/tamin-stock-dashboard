import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

interface TxRow {
  id: string;
  portfolio_id: string;
  ticker: string;
  company_name: string;
  tx_type: "BUY" | "SELL" | "DIVIDEND" | "CASH_IN" | "CASH_OUT";
  trade_date: string;
  shares: number;
  price: number;
  fee: number;
  note: string;
}

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ portfolios: [] });
  }
  const sb = await createSupabaseServerClient();
  const [{ data: portfolios, error }, { data: allTxs }] = await Promise.all([
    sb
      .from("virtual_portfolios")
      .select("*")
      .order("created_at", { ascending: false }),
    sb
      .from("virtual_transactions")
      .select("*")
      .order("trade_date", { ascending: true }),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const pList = portfolios ?? [];
  const txList = (allTxs ?? []) as TxRow[];
  const tickers = Array.from(
    new Set(
      txList
        .map((t) => t.ticker?.toUpperCase())
        .filter((t): t is string => Boolean(t && t !== "CASH"))
    )
  );

  const uMap = new Map<string, Record<string, unknown>>();
  if (tickers.length > 0) {
    const { data: uRows } = await sb
      .from("screener_universe")
      .select("ticker, name, sector, price, roic, fcf_yield, forward_pe")
      .in("ticker", tickers);
    for (const r of uRows ?? []) {
      uMap.set(String(r.ticker).toUpperCase(), r);
    }
  }

  const txByPortfolio = new Map<string, TxRow[]>();
  for (const tx of txList) {
    const arr = txByPortfolio.get(tx.portfolio_id) ?? [];
    arr.push(tx);
    txByPortfolio.set(tx.portfolio_id, arr);
  }

  const enriched = pList.map((p: Record<string, unknown>) => {
    const pid = String(p.id);
    const txs = txByPortfolio.get(pid) ?? [];
    const initialCash = Number(p.initial_cash ?? 100000);
    let cash = initialCash;
    let totalDeposited = initialCash;
    let realizedGain = 0;
    let totalDividends = 0;

    const posMap = new Map<
      string,
      { ticker: string; companyName: string; shares: number; costBasis: number }
    >();

    for (const tx of txs) {
      const tk = tx.ticker.toUpperCase();
      const sh = Number(tx.shares ?? 0);
      const pr = Number(tx.price ?? 0);
      const fee = Number(tx.fee ?? 0);

      if (tx.tx_type === "CASH_IN") {
        cash += pr;
        totalDeposited += pr;
      } else if (tx.tx_type === "CASH_OUT") {
        cash -= pr;
        totalDeposited -= pr;
      } else if (tx.tx_type === "DIVIDEND") {
        const divAmt = sh > 0 ? sh * pr : pr;
        cash += divAmt;
        totalDividends += divAmt;
      } else if (tx.tx_type === "BUY") {
        const gross = sh * pr + fee;
        cash -= gross;
        const cur = posMap.get(tk) ?? {
          ticker: tk,
          companyName: tx.company_name || tk,
          shares: 0,
          costBasis: 0,
        };
        cur.shares += sh;
        cur.costBasis += gross;
        posMap.set(tk, cur);
      } else if (tx.tx_type === "SELL") {
        const proceeds = sh * pr - fee;
        cash += proceeds;
        const cur = posMap.get(tk);
        if (cur && cur.shares > 0) {
          const avg = cur.costBasis / cur.shares;
          const soldShares = Math.min(sh, cur.shares);
          realizedGain += proceeds - soldShares * avg;
          cur.shares -= soldShares;
          cur.costBasis -= soldShares * avg;
          if (cur.shares <= 1e-6) posMap.delete(tk);
        }
      }
    }

    let holdingsValue = 0;
    const rawHoldings = Array.from(posMap.values()).map((pos) => {
      const u = uMap.get(pos.ticker) ?? {};
      const avgCost = pos.shares > 0 ? pos.costBasis / pos.shares : 0;
      const curPrice = u.price != null ? Number(u.price) : avgCost;
      const marketValue = pos.shares * curPrice;
      holdingsValue += marketValue;
      const gainUsd = marketValue - pos.costBasis;
      const gainPct =
        pos.costBasis > 0 ? (gainUsd / pos.costBasis) * 100 : 0;
      return {
        ticker: pos.ticker,
        company_name: (u.name as string) || pos.companyName,
        sector: (u.sector as string) || "기타",
        shares: Number(pos.shares.toFixed(4)),
        avg_cost: Number(avgCost.toFixed(2)),
        current_price: Number(curPrice.toFixed(2)),
        market_value: Number(marketValue.toFixed(2)),
        gain_usd: Number(gainUsd.toFixed(2)),
        gain_pct: Number(gainPct.toFixed(2)),
        roic: u.roic != null ? Number(u.roic) : null,
        fcf_yield: u.fcf_yield != null ? Number(u.fcf_yield) : null,
        forward_pe: u.forward_pe != null ? Number(u.forward_pe) : null,
      };
    });

    const totalEquity = holdingsValue + Math.max(0, cash);
    const totalReturnUsd = totalEquity - totalDeposited;
    const totalReturnPct =
      totalDeposited > 0 ? (totalReturnUsd / totalDeposited) * 100 : 0;

    // Portfolio Health diagnostics (SA-inspired)
    const holdingsWithWeight = rawHoldings
      .map((h) => ({
        ...h,
        weight_pct:
          totalEquity > 0
            ? Number(((h.market_value / totalEquity) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.market_value - a.market_value);

    const sectorWeights = new Map<string, number>();
    let weightedRoic = 0;
    let roicW = 0;
    let weightedFcfY = 0;
    let fcfW = 0;
    for (const h of holdingsWithWeight) {
      sectorWeights.set(
        h.sector,
        (sectorWeights.get(h.sector) ?? 0) + h.weight_pct
      );
      if (h.roic != null) {
        weightedRoic += h.roic * h.weight_pct;
        roicW += h.weight_pct;
      }
      if (h.fcf_yield != null) {
        weightedFcfY += h.fcf_yield * h.weight_pct;
        fcfW += h.weight_pct;
      }
    }

    const warnings: string[] = [];
    if (holdingsWithWeight[0] && holdingsWithWeight[0].weight_pct > 25) {
      warnings.push(
        `단일 종목 집중 주의: ${holdingsWithWeight[0].ticker} 비중 ${holdingsWithWeight[0].weight_pct}%`
      );
    }
    const topSector = Array.from(sectorWeights.entries()).sort(
      (a, b) => b[1] - a[1]
    )[0];
    if (topSector && topSector[1] > 45) {
      warnings.push(
        `섹터 편중 주의: ${topSector[0]} 비중 ${topSector[1].toFixed(1)}%`
      );
    }

    return {
      ...p,
      cash_balance: Number(cash.toFixed(2)),
      holdings_value: Number(holdingsValue.toFixed(2)),
      total_equity: Number(totalEquity.toFixed(2)),
      total_deposited: Number(totalDeposited.toFixed(2)),
      total_return_usd: Number(totalReturnUsd.toFixed(2)),
      total_return_pct: Number(totalReturnPct.toFixed(2)),
      realized_gain_usd: Number(realizedGain.toFixed(2)),
      total_dividends_usd: Number(totalDividends.toFixed(2)),
      holdings: holdingsWithWeight,
      transactions: [...txs].reverse(),
      health: {
        weighted_roic: roicW > 0 ? Number((weightedRoic / roicW).toFixed(1)) : null,
        weighted_fcf_yield:
          fcfW > 0 ? Number((weightedFcfY / fcfW).toFixed(2)) : null,
        top_sector: topSector ? { name: topSector[0], weight: Number(topSector[1].toFixed(1)) } : null,
        warnings,
      },
    };
  });

  return NextResponse.json({ portfolios: enriched });
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const sb = await createSupabaseServerClient();
  const body = (await req.json()) as {
    portfolio_id?: string;
    name?: string;
    description?: string;
    mode?: "ledger" | "basket";
    initial_cash?: number;
    benchmark_ticker?: string;
    source_label?: string;
    transaction?: {
      ticker: string;
      company_name?: string;
      tx_type: "BUY" | "SELL" | "DIVIDEND" | "CASH_IN" | "CASH_OUT";
      trade_date: string;
      shares: number;
      price: number;
      fee?: number;
      note?: string;
    };
    transactions?: Array<{
      ticker: string;
      company_name?: string;
      tx_type: "BUY" | "SELL" | "DIVIDEND" | "CASH_IN" | "CASH_OUT";
      trade_date: string;
      shares: number;
      price: number;
      fee?: number;
      note?: string;
    }>;
  };

  // Mode A: Add transaction to existing portfolio
  if (body.portfolio_id && body.transaction) {
    const tx = body.transaction;
    const { data, error } = await sb
      .from("virtual_transactions")
      .insert({
        portfolio_id: body.portfolio_id,
        ticker: tx.ticker.trim().toUpperCase(),
        company_name: (tx.company_name ?? tx.ticker).trim(),
        tx_type: tx.tx_type,
        trade_date: tx.trade_date || new Date().toISOString().slice(0, 10),
        shares: Number(tx.shares ?? 0),
        price: Number(tx.price ?? 0),
        fee: Number(tx.fee ?? 0),
        note: (tx.note ?? "").trim(),
      })
      .select("*")
      .single();
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ transaction: data });
  }

  // Mode B: Create new virtual portfolio (with optional initial basket transactions)
  const name = (body.name ?? "").trim();
  if (!name) {
    return NextResponse.json(
      { error: "가상 포트폴리오 이름이 필요합니다." },
      { status: 400 }
    );
  }
  const { data: created, error } = await sb
    .from("virtual_portfolios")
    .insert({
      name,
      description: (body.description ?? "").trim(),
      mode: body.mode ?? "ledger",
      initial_cash: Number(body.initial_cash ?? 100000),
      benchmark_ticker: (body.benchmark_ticker ?? "SPY").trim().toUpperCase(),
      source_label: (body.source_label ?? "").trim(),
    })
    .select("*")
    .single();
  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || "생성 실패" },
      { status: 500 }
    );
  }

  if (Array.isArray(body.transactions) && body.transactions.length > 0) {
    const rows = body.transactions.map((tx) => ({
      portfolio_id: created.id,
      ticker: tx.ticker.trim().toUpperCase(),
      company_name: (tx.company_name ?? tx.ticker).trim(),
      tx_type: tx.tx_type ?? "BUY",
      trade_date: tx.trade_date || new Date().toISOString().slice(0, 10),
      shares: Number(tx.shares ?? 0),
      price: Number(tx.price ?? 0),
      fee: Number(tx.fee ?? 0),
      note: (tx.note ?? "").trim(),
    }));
    await sb.from("virtual_transactions").insert(rows);
  }

  return NextResponse.json({ portfolio: created });
}

export async function DELETE(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ error: "Supabase 미설정" }, { status: 400 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  const txId = searchParams.get("txId");
  const sb = await createSupabaseServerClient();

  if (txId) {
    const { error } = await sb
      .from("virtual_transactions")
      .delete()
      .eq("id", txId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  if (id) {
    const { error } = await sb.from("virtual_portfolios").delete().eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "id 또는 txId 필요" }, { status: 400 });
}
