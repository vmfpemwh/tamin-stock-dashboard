import { Snaptrade, SnaptradeAuth } from "snaptrade-typescript-sdk";
import { SupabaseClient } from "@supabase/supabase-js";

const CORE_SWEEP_SYMBOLS = new Set([
  "SPAXX",
  "FDRXX",
  "FCASH",
  "FZFXX",
  "VMFXX",
  "SWVXX",
  "CORE",
]);

interface SnapAccountItem {
  id: string;
  display_name?: string;
  name?: string;
  institution_name?: string;
  masked_account_number?: string;
  raw_type?: string;
  kind?: string;
  status?: string;
  net_value?: { amount?: number | string };
}

interface SnapPositionItem {
  instrument?: {
    kind?: string;
    symbol?: string;
    raw_symbol?: string;
    description?: string;
  };
  units?: number | string;
  price?: number | string;
  cost_basis?: number | string | null;
}

interface SnapTxItem {
  transaction_id?: string;
  type?: string;
  date?: string;
  description?: string;
  instrument?: {
    kind?: string;
    symbol?: string;
    raw_symbol?: string;
  } | null;
  units?: number | string | null;
  price?: number | string | null;
  amount?: number | string | null;
  fee?: number | string | null;
}

export interface SnapTradeSyncSummary {
  synced_at: string;
  accounts_synced: number;
  holdings_synced: number;
  transactions_synced: number;
  accounts: Array<{
    id: string;
    account_name: string;
    account_type: string;
    positions_count: number;
    transactions_count: number;
    cash_balance: number;
    total_market_value: number;
  }>;
}

export function isSnapTradeConfigured(): boolean {
  return Boolean(
    process.env.SNAPTRADE_CLIENT_ID?.trim() &&
      process.env.SNAPTRADE_CONSUMER_KEY?.trim()
  );
}

function createSnapTradeClient() {
  const clientId = process.env.SNAPTRADE_CLIENT_ID?.trim();
  const consumerKey = process.env.SNAPTRADE_CONSUMER_KEY?.trim();
  if (!clientId || !consumerKey) {
    throw new Error("SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY 미설정");
  }
  return new Snaptrade({
    auth: SnaptradeAuth.personalApiKey({ clientId, consumerKey }),
  });
}

function mapAccountMeta(acc: SnapAccountItem): {
  brokerName: string;
  accountName: string;
  accountType: "individual" | "401k" | "ira" | "other";
} {
  const rawType = (acc.raw_type || "").toUpperCase();
  const disp = (acc.display_name || acc.name || "").trim();
  const mask = acc.masked_account_number ? ` (${acc.masked_account_number})` : "";
  const brokerName = acc.institution_name?.trim() || "Fidelity";

  if (rawType.includes("ROTH") || /roth/i.test(disp)) {
    return {
      brokerName,
      accountName: `${disp || "Roth IRA"}${mask}`,
      accountType: "ira",
    };
  }
  if (rawType.includes("IRA") || /ira/i.test(disp)) {
    return {
      brokerName,
      accountName: `${disp || "IRA"}${mask}`,
      accountType: "ira",
    };
  }
  if (rawType.includes("401") || /401k|401\(k\)/i.test(disp)) {
    return {
      brokerName,
      accountName: `${disp || "401(k)"}${mask}`,
      accountType: "401k",
    };
  }
  if (rawType === "I" || /individual|brokerage/i.test(disp)) {
    return {
      brokerName,
      accountName: `${disp || "Individual Brokerage"}${mask}`,
      accountType: "individual",
    };
  }
  return {
    brokerName,
    accountName: `${disp || rawType || "Brokerage Account"}${mask}`,
    accountType: "other",
  };
}

function normalizeTxType(
  rawType?: string
): "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER" {
  const t = (rawType || "").toUpperCase();
  if (t === "BUY" || t === "PURCHASE" || t === "REINVESTMENT") return "BUY";
  if (t === "SELL" || t === "SALE") return "SELL";
  if (t === "DIVIDEND" || t === "DIV") return "DIVIDEND";
  if (t === "SPLIT" || t === "STOCK_SPLIT") return "SPLIT";
  return "OTHER";
}

function toNumber(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function syncSnapTradeToSupabase(
  sb: SupabaseClient
): Promise<SnapTradeSyncSummary> {
  const client = createSnapTradeClient();
  const nowIso = new Date().toISOString();

  // 1. Fetch all connected SnapTrade accounts
  const accRes = await client.accountInformation.listAllUserAccounts();
  const rawAccBody = accRes.data as unknown as {
    results?: SnapAccountItem[];
    data?: SnapAccountItem[];
  };
  const snapAccounts: SnapAccountItem[] = Array.isArray(rawAccBody)
    ? (rawAccBody as unknown as SnapAccountItem[])
    : rawAccBody?.results ?? rawAccBody?.data ?? [];

  // Load existing accounts from Supabase
  const { data: existingAccounts } = await sb
    .from("accounts")
    .select("*");
  const dbAccounts = (existingAccounts ?? []) as Array<{
    id: string;
    broker_name: string;
    account_name: string;
    account_type: string;
    sync_mode: string;
    external_account_id: string | null;
  }>;

  let totalHoldings = 0;
  let totalTxs = 0;
  const syncedAccounts: SnapTradeSyncSummary["accounts"] = [];

  for (const sa of snapAccounts) {
    if (sa.status && sa.status.toLowerCase() === "closed") continue;
    const meta = mapAccountMeta(sa);

    // Fetch balance, positions, and paginated transactions for this account
    const [balRes, posRes] = await Promise.all([
      client.accountInformation
        .getAccountBalancesV2({ accountId: sa.id })
        .catch(() => null),
      client.accountInformation
        .getAllAccountPositions({ accountId: sa.id })
        .catch(() => null),
    ]);

    const balData = balRes?.data as unknown as {
      cash?: Array<{ currency?: string; amount?: number | string }>;
    } | null;
    const cashUsd =
      (balData?.cash ?? []).reduce((sum, c) => {
        const amt = toNumber(c.amount) ?? 0;
        return sum + amt;
      }, 0) || 0;

    // Resolve or upsert account row in public.accounts
    let dbAcc = dbAccounts.find((a) => a.external_account_id === sa.id);
    if (!dbAcc && meta.accountType === "individual") {
      // Reuse placeholder Fidelity Individual row if present
      dbAcc = dbAccounts.find(
        (a) =>
          !a.external_account_id &&
          a.broker_name.toLowerCase().includes("fidelity") &&
          a.account_type === "individual"
      );
    }

    let dbAccountId: string;
    if (dbAcc) {
      dbAccountId = dbAcc.id;
      await sb
        .from("accounts")
        .update({
          broker_name: meta.brokerName,
          account_name: meta.accountName,
          account_type: meta.accountType,
          sync_mode: "snaptrade",
          external_account_id: sa.id,
          cash_balance: Number(cashUsd.toFixed(2)),
          last_synced_at: nowIso,
        })
        .eq("id", dbAccountId);
      dbAcc.external_account_id = sa.id;
    } else {
      const { data: inserted, error } = await sb
        .from("accounts")
        .insert({
          broker_name: meta.brokerName,
          account_name: meta.accountName,
          account_type: meta.accountType,
          sync_mode: "snaptrade",
          external_account_id: sa.id,
          cash_balance: Number(cashUsd.toFixed(2)),
          last_synced_at: nowIso,
        })
        .select("id")
        .single();
      if (error || !inserted) {
        throw new Error(`계좌 저장 실패 (${meta.accountName}): ${error?.message}`);
      }
      dbAccountId = inserted.id;
    }

    // 2. Sync positions (holdings + cost_basis)
    const rawPosBody = posRes?.data as unknown as {
      results?: SnapPositionItem[];
      data?: SnapPositionItem[];
    } | null;
    const snapPositions: SnapPositionItem[] = Array.isArray(rawPosBody)
      ? (rawPosBody as unknown as SnapPositionItem[])
      : rawPosBody?.results ?? rawPosBody?.data ?? [];

    const holdingRows: Array<{
      account_id: string;
      ticker: string;
      name: string;
      shares: number;
      avg_cost: number | null;
      market_price: number | null;
      market_value: number;
      asset_class: "equity" | "etf" | "fund" | "cash";
      synced_at: string;
    }> = [];

    let accMarketValue = 0;
    for (const p of snapPositions) {
      const sym = (p.instrument?.symbol || p.instrument?.raw_symbol || "")
        .trim()
        .toUpperCase();
      if (!sym || CORE_SWEEP_SYMBOLS.has(sym)) continue;
      const units = toNumber(p.units) ?? 0;
      if (units <= 0) continue;
      const price = toNumber(p.price);
      const avgCost = toNumber(p.cost_basis);
      const mktVal =
        price != null ? Number((units * price).toFixed(2)) : 0;
      const kind = (p.instrument?.kind || "").toLowerCase();
      const assetClass: "equity" | "etf" | "fund" | "cash" =
        kind === "etf"
          ? "etf"
          : kind.includes("fund")
          ? "fund"
          : kind === "cash"
          ? "cash"
          : "equity";

      accMarketValue += mktVal;
      holdingRows.push({
        account_id: dbAccountId,
        ticker: sym,
        name: p.instrument?.description?.trim() || sym,
        shares: Number(units.toFixed(6)),
        avg_cost: avgCost != null ? Number(avgCost.toFixed(4)) : null,
        market_price: price != null ? Number(price.toFixed(4)) : null,
        market_value: mktVal,
        asset_class: assetClass,
        synced_at: nowIso,
      });
    }

    // Replace holdings for this account cleanly
    await sb.from("holdings").delete().eq("account_id", dbAccountId);
    if (holdingRows.length > 0) {
      const { error: holdErr } = await sb.from("holdings").insert(holdingRows);
      if (holdErr) {
        throw new Error(`보유종목 저장 실패: ${holdErr.message}`);
      }
      // Auto-sync held tickers into stocks table with status = 'Holding'
      const heldTickers = Array.from(new Set(holdingRows.map((h) => h.ticker)));
      await sb
        .from("stocks")
        .update({ status: "Holding", updated_at: nowIso })
        .in("ticker", heldTickers)
        .neq("status", "Holding");
      const { data: existingStockRows } = await sb
        .from("stocks")
        .select("ticker")
        .in("ticker", heldTickers);
      const existingSet = new Set(
        (existingStockRows ?? []).map((r) => String(r.ticker).toUpperCase())
      );
      const missingStocks = holdingRows
        .filter((h) => !existingSet.has(h.ticker))
        .reduce(
          (acc, h) => {
            if (!acc.some((x) => x.ticker === h.ticker)) {
              acc.push({
                ticker: h.ticker,
                name: h.name,
                status: "Holding",
                country: "US",
              });
            }
            return acc;
          },
          [] as Array<{ ticker: string; name: string; status: string; country: string }>
        );
      if (missingStocks.length > 0) {
        await sb.from("stocks").insert(missingStocks);
      }
    }
    totalHoldings += holdingRows.length;

    // 3. Paginate & upsert transactions (BUY / SELL / DIVIDEND / SPLIT, skipping money market sweeps)
    const txRows: Array<{
      account_id: string;
      external_tx_id: string;
      ticker: string;
      tx_type: "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER";
      trade_date: string;
      units: number;
      price: number | null;
      amount: number | null;
      fee: number;
      description: string;
      source: "snaptrade";
    }> = [];

    let offset = 0;
    const limit = 100;
    let totalExpected = 100;
    while (offset < totalExpected && offset < 1000) {
      const txRes = await client.accountInformation
        .getAccountTransactions({ accountId: sa.id, limit, offset })
        .catch(() => null);
      if (!txRes) break;
      const body = txRes.data as unknown as {
        data?: SnapTxItem[];
        results?: SnapTxItem[];
        pagination?: { total?: number; offset?: number; limit?: number };
      };
      const items = body.data ?? body.results ?? [];
      if (body.pagination?.total != null) {
        totalExpected = body.pagination.total;
      } else {
        totalExpected = offset + items.length;
      }

      for (const tx of items) {
        const sym = (tx.instrument?.symbol || tx.instrument?.raw_symbol || "")
          .trim()
          .toUpperCase();
        if (!sym || CORE_SWEEP_SYMBOLS.has(sym)) continue;
        const txType = normalizeTxType(tx.type);
        if (txType === "OTHER") continue;

        const tradeDate = String(tx.date || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) continue;

        const extId =
          tx.transaction_id ||
          `${tradeDate}-${txType}-${sym}-${tx.units ?? 0}-${tx.amount ?? 0}`;

        txRows.push({
          account_id: dbAccountId,
          external_tx_id: extId,
          ticker: sym,
          tx_type: txType,
          trade_date: tradeDate,
          units: Math.abs(toNumber(tx.units) ?? 0),
          price: toNumber(tx.price),
          amount: toNumber(tx.amount),
          fee: Math.abs(toNumber(tx.fee) ?? 0),
          description: (tx.description || "").slice(0, 300),
          source: "snaptrade",
        });
      }

      if (items.length < limit) break;
      offset += limit;
    }

    if (txRows.length > 0) {
      // Deduplicate within batch by external_tx_id
      const dedup = Array.from(
        new Map(txRows.map((r) => [r.external_tx_id, r])).values()
      );
      const { error: txErr } = await sb
        .from("account_transactions")
        .upsert(dedup, { onConflict: "account_id,external_tx_id" });
      if (txErr) {
        throw new Error(`거래내역 저장 실패: ${txErr.message}`);
      }
      totalTxs += dedup.length;
    }

    syncedAccounts.push({
      id: dbAccountId,
      account_name: meta.accountName,
      account_type: meta.accountType,
      positions_count: holdingRows.length,
      transactions_count: txRows.length,
      cash_balance: Number(cashUsd.toFixed(2)),
      total_market_value: Number(accMarketValue.toFixed(2)),
    });
  }

  return {
    synced_at: nowIso,
    accounts_synced: syncedAccounts.length,
    holdings_synced: totalHoldings,
    transactions_synced: totalTxs,
    accounts: syncedAccounts,
  };
}
