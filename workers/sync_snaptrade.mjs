/**
 * Standalone Daily SnapTrade -> Supabase Sync Script
 * Runs unattended in GitHub Actions (weekdays after market close) or locally:
 *   node workers/sync_snaptrade.mjs
 */
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { Snaptrade, SnaptradeAuth } from "snaptrade-typescript-sdk";

// Load .env.local when run locally
const envLocalPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envLocalPath)) {
  const txt = fs.readFileSync(envLocalPath, "utf8");
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^"|"$/g, "").trim();
    }
  }
}

const CORE_SWEEP_SYMBOLS = new Set([
  "SPAXX",
  "FDRXX",
  "FCASH",
  "FZFXX",
  "VMFXX",
  "SWVXX",
  "CORE",
]);

function toNumber(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapAccountMeta(acc) {
  const rawType = (acc.raw_type || "").toUpperCase();
  const disp = (acc.display_name || acc.name || "").trim();
  const mask = acc.masked_account_number ? ` (${acc.masked_account_number})` : "";
  const brokerName = acc.institution_name?.trim() || "Fidelity";
  if (rawType.includes("ROTH") || /roth/i.test(disp)) {
    return { brokerName, accountName: `${disp || "Roth IRA"}${mask}`, accountType: "ira" };
  }
  if (rawType.includes("IRA") || /ira/i.test(disp)) {
    return { brokerName, accountName: `${disp || "IRA"}${mask}`, accountType: "ira" };
  }
  if (rawType.includes("401") || /401k|401\(k\)/i.test(disp)) {
    return { brokerName, accountName: `${disp || "401(k)"}${mask}`, accountType: "401k" };
  }
  if (rawType === "I" || /individual|brokerage/i.test(disp)) {
    return { brokerName, accountName: `${disp || "Individual Brokerage"}${mask}`, accountType: "individual" };
  }
  return { brokerName, accountName: `${disp || rawType || "Brokerage"}${mask}`, accountType: "other" };
}

function normalizeTxType(rawType) {
  const t = (rawType || "").toUpperCase();
  if (t === "BUY" || t === "PURCHASE" || t === "REINVESTMENT") return "BUY";
  if (t === "SELL" || t === "SALE") return "SELL";
  if (t === "DIVIDEND" || t === "DIV") return "DIVIDEND";
  if (t === "SPLIT" || t === "STOCK_SPLIT") return "SPLIT";
  return "OTHER";
}

async function main() {
  const clientId = process.env.SNAPTRADE_CLIENT_ID?.trim();
  const consumerKey = process.env.SNAPTRADE_CONSUMER_KEY?.trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!clientId || !consumerKey) {
    console.log("[sync_snaptrade] SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY not set. Skipping.");
    return;
  }
  if (!supabaseUrl || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  const sb = createClient(supabaseUrl, serviceKey);
  const client = new Snaptrade({
    auth: SnaptradeAuth.personalApiKey({ clientId, consumerKey }),
  });

  const nowIso = new Date().toISOString();
  const accRes = await client.accountInformation.listAllUserAccounts();
  const snapAccounts = Array.isArray(accRes.data)
    ? accRes.data
    : accRes.data?.results ?? accRes.data?.data ?? [];

  const { data: existingAccounts } = await sb.from("accounts").select("*");
  const dbAccounts = existingAccounts ?? [];

  let totalHoldings = 0;
  let totalTxs = 0;

  for (const sa of snapAccounts) {
    if (sa.status && sa.status.toLowerCase() === "closed") continue;
    const meta = mapAccountMeta(sa);

    const [balRes, posRes] = await Promise.all([
      client.accountInformation.getAccountBalancesV2({ accountId: sa.id }).catch(() => null),
      client.accountInformation.getAllAccountPositions({ accountId: sa.id }).catch(() => null),
    ]);

    const cashUsd =
      (balRes?.data?.cash ?? []).reduce((s, c) => s + (toNumber(c.amount) ?? 0), 0) || 0;

    let dbAcc = dbAccounts.find((a) => a.external_account_id === sa.id);
    if (!dbAcc && meta.accountType === "individual") {
      dbAcc = dbAccounts.find(
        (a) =>
          !a.external_account_id &&
          a.broker_name.toLowerCase().includes("fidelity") &&
          a.account_type === "individual"
      );
    }

    let dbAccountId;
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
      if (error || !inserted) throw new Error(error?.message || "Account insert failed");
      dbAccountId = inserted.id;
    }

    const snapPositions = Array.isArray(posRes?.data)
      ? posRes.data
      : posRes?.data?.results ?? posRes?.data?.data ?? [];

    const holdingRows = [];
    for (const p of snapPositions) {
      const sym = (p.instrument?.symbol || p.instrument?.raw_symbol || "").trim().toUpperCase();
      if (!sym || CORE_SWEEP_SYMBOLS.has(sym)) continue;
      const units = toNumber(p.units) ?? 0;
      if (units <= 0) continue;
      const price = toNumber(p.price);
      const avgCost = toNumber(p.cost_basis);
      const kind = (p.instrument?.kind || "").toLowerCase();
      holdingRows.push({
        account_id: dbAccountId,
        ticker: sym,
        name: p.instrument?.description?.trim() || sym,
        shares: Number(units.toFixed(6)),
        avg_cost: avgCost != null ? Number(avgCost.toFixed(4)) : null,
        market_price: price != null ? Number(price.toFixed(4)) : null,
        market_value: price != null ? Number((units * price).toFixed(2)) : 0,
        asset_class: kind === "etf" ? "etf" : kind.includes("fund") ? "fund" : "equity",
        synced_at: nowIso,
      });
    }

    await sb.from("holdings").delete().eq("account_id", dbAccountId);
    if (holdingRows.length > 0) {
      const { error } = await sb.from("holdings").insert(holdingRows);
      if (error) throw new Error(error.message);
    }
    totalHoldings += holdingRows.length;

    const txRows = [];
    let offset = 0;
    let totalExpected = 100;
    while (offset < totalExpected && offset < 1000) {
      const txRes = await client.accountInformation
        .getAccountTransactions({ accountId: sa.id, limit: 100, offset })
        .catch(() => null);
      if (!txRes) break;
      const items = txRes.data?.data ?? txRes.data?.results ?? [];
      totalExpected = txRes.data?.pagination?.total ?? offset + items.length;
      for (const tx of items) {
        const sym = (tx.instrument?.symbol || tx.instrument?.raw_symbol || "").trim().toUpperCase();
        if (!sym || CORE_SWEEP_SYMBOLS.has(sym)) continue;
        const txType = normalizeTxType(tx.type);
        if (txType === "OTHER") continue;
        const tradeDate = String(tx.date || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) continue;
        txRows.push({
          account_id: dbAccountId,
          external_tx_id:
            tx.transaction_id ||
            `${tradeDate}-${txType}-${sym}-${tx.units ?? 0}-${tx.amount ?? 0}`,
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
      if (items.length < 100) break;
      offset += 100;
    }

    if (txRows.length > 0) {
      const dedup = Array.from(new Map(txRows.map((r) => [r.external_tx_id, r])).values());
      const { error } = await sb
        .from("account_transactions")
        .upsert(dedup, { onConflict: "account_id,external_tx_id" });
      if (error) throw new Error(error.message);
      totalTxs += dedup.length;
    }

    console.log(
      `[sync_snaptrade] Synced ${meta.brokerName} ${meta.accountName}: ${holdingRows.length} holdings, ${txRows.length} txs, cash=$${cashUsd.toFixed(2)}`
    );
  }

  console.log(
    `[sync_snaptrade] Done! Accounts=${snapAccounts.length}, Holdings=${totalHoldings}, Transactions=${totalTxs}`
  );
}

main().catch((e) => {
  console.error("[sync_snaptrade] Error:", e);
  process.exit(1);
});
