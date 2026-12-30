import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  AccountRecord,
  AccountTransactionRecord,
  DashboardPayload,
  FinancialSnapshot,
  HoldingRecord,
  MacroSnapshot,
  NewsItem,
  QuarterlyUpdate,
  StockRecord,
  UserSettings,
} from "./types";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "./supabase/server";

const DATA_DIR = path.join(process.cwd(), "data");
const SEED_PATH = path.join(DATA_DIR, "notion-seed.json");
const CACHE_PATH = path.join(DATA_DIR, "live-cache.json");
const LOCAL_STATE_PATH = path.join(DATA_DIR, "local-state.json");

interface LocalState {
  stocks: StockRecord[];
  accounts: AccountRecord[];
  holdings: HoldingRecord[];
  quarterly_updates: QuarterlyUpdate[];
  settings: UserSettings;
}

const DEFAULT_SETTINGS: UserSettings = {
  research_max_weight_pct: 3.0,
  conviction_target_weight_pct: 18.0,
  max_single_weight_pct: 30.0,
  vix_alert_threshold: 25.0,
  fear_greed_buy_zone: 30.0,
};

const DEFAULT_ACCOUNTS: AccountRecord[] = [
  {
    id: "acc-fidelity",
    broker_name: "Fidelity",
    account_name: "Individual Brokerage (개별주식)",
    account_type: "individual",
    sync_mode: "snaptrade",
    cash_balance: 0,
    last_synced_at: null,
  },
  {
    id: "acc-vanguard",
    broker_name: "Vanguard",
    account_name: "401(k) Retirement",
    account_type: "401k",
    sync_mode: "csv",
    cash_balance: 0,
    last_synced_at: null,
  },
  {
    id: "acc-merrill",
    broker_name: "Merrill Lynch",
    account_name: "401(k) Benefits OnLine",
    account_type: "401k",
    sync_mode: "csv",
    cash_balance: 0,
    last_synced_at: null,
  },
];

function loadLiveCache(): {
  updated_at: string | null;
  macro: MacroSnapshot | null;
  metrics: Record<string, FinancialSnapshot>;
  news: NewsItem[];
} {
  if (!fs.existsSync(CACHE_PATH)) {
    return { updated_at: null, macro: null, metrics: {}, news: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_PATH, "utf-8"));
    return {
      updated_at: raw.updated_at ?? null,
      macro: raw.macro ?? null,
      metrics: raw.metrics ?? {},
      news: raw.news ?? [],
    };
  } catch {
    return { updated_at: null, macro: null, metrics: {}, news: [] };
  }
}

function initLocalState(): LocalState {
  if (fs.existsSync(LOCAL_STATE_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(LOCAL_STATE_PATH, "utf-8"));
    } catch {
      // recreate below
    }
  }

  let stocks: StockRecord[] = [];
  if (fs.existsSync(SEED_PATH)) {
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8"));
    stocks = (seed.stocks ?? []).map((s: Record<string, unknown>) => ({
      ...s,
      todos: Array.isArray(s.todos)
        ? (s.todos as Record<string, unknown>[]).map((t) => ({
            id: String(t.id ?? crypto.randomUUID()),
            title: String(t.title ?? ""),
            is_done: Boolean(t.is_done),
            category: String(t.category ?? "Research"),
          }))
        : [],
      questions: Array.isArray(s.questions)
        ? (s.questions as Record<string, unknown>[]).map((q) => ({
            id: String(q.id ?? crypto.randomUUID()),
            question: String(q.question ?? ""),
            status: (q.status as "open" | "answered" | "dodged") ?? "open",
            latest_answer: String(q.latest_answer ?? ""),
            source_quarter: String(q.source_quarter ?? ""),
          }))
        : [],
    })) as StockRecord[];
  }

  const initial: LocalState = {
    stocks,
    accounts: DEFAULT_ACCOUNTS,
    holdings: [],
    quarterly_updates: [],
    settings: DEFAULT_SETTINGS,
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_STATE_PATH, JSON.stringify(initial, null, 2), "utf-8");
  return initial;
}

function saveLocalState(state: LocalState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_STATE_PATH, JSON.stringify(state, null, 2), "utf-8");
}

export async function getDashboardData(): Promise<DashboardPayload> {
  if (isSupabaseServerConfigured()) {
    try {
      return await getDashboardDataFromSupabase();
    } catch (err) {
      console.error("[store] Supabase load failed, falling back to local:", err);
    }
  }

  const state = initLocalState();
  const cache = loadLiveCache();

  const enrichedStocks = state.stocks.map((s) => ({
    ...s,
    metrics: cache.metrics[s.ticker.toUpperCase()] ?? null,
    quarterly_updates: state.quarterly_updates.filter(
      (q) => q.ticker.toUpperCase() === s.ticker.toUpperCase()
    ),
  }));

  // Update holdings market values with latest cached prices if available
  const enrichedHoldings = state.holdings.map((h) => {
    const m = cache.metrics[h.ticker.toUpperCase()];
    const price = m?.price ?? h.market_price;
    const marketValue =
      price != null && h.shares > 0
        ? Number((price * h.shares).toFixed(2))
        : h.market_value;
    return { ...h, market_price: price, market_value: marketValue };
  });

  return {
    mode: "local_preview",
    macro: cache.macro,
    stocks: enrichedStocks,
    accounts: state.accounts,
    holdings: enrichedHoldings,
    transactions: [],
    news: cache.news,
    quarterly_updates: state.quarterly_updates,
    settings: state.settings,
    cache_updated_at: cache.updated_at,
  };
}

async function getDashboardDataFromSupabase(): Promise<DashboardPayload> {
  const sb = await createSupabaseServerClient();

  const [
    stocksRes,
    todosRes,
    questionsRes,
    updatesRes,
    snapshotsRes,
    accountsRes,
    holdingsRes,
    overridesRes,
    txsRes,
    macroRes,
    newsRes,
    settingsRes,
    notesRes,
    docsRes,
  ] = await Promise.all([
    sb.from("stocks").select("*").order("research_priority", { ascending: false }),
    sb.from("stock_todos").select("*").order("created_at", { ascending: true }),
    sb.from("stock_questions").select("*").order("created_at", { ascending: true }),
    sb.from("quarterly_updates").select("*").order("filed_date", { ascending: false }),
    sb.from("financial_snapshots").select("*").order("as_of_date", { ascending: false }),
    sb.from("accounts").select("*").order("created_at", { ascending: true }),
    sb.from("holdings").select("*"),
    sb.from("cost_basis_overrides").select("*"),
    sb.from("account_transactions").select("*").order("trade_date", { ascending: false }).limit(500),
    sb.from("macro_snapshots").select("*").order("as_of_date", { ascending: false }).limit(1),
    sb.from("stock_news").select("*").order("published_at", { ascending: false }).limit(80),
    sb.from("user_settings").select("*").eq("id", 1).maybeSingle(),
    sb.from("stock_notes").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
    sb.from("stock_documents").select("*").order("created_at", { ascending: false }),
  ]);

  const rawStocks = stocksRes.data ?? [];
  const rawTodos = todosRes.data ?? [];
  const rawQuestions = questionsRes.data ?? [];
  const rawUpdates = updatesRes.data ?? [];
  const rawSnapshots = snapshotsRes.data ?? [];
  const rawNotes = notesRes.data ?? [];
  const rawDocs = docsRes.data ?? [];

  const latestSnapByStockId = new Map<string, FinancialSnapshot>();
  const tickerByStockId = new Map<string, string>();
  for (const s of rawStocks) {
    tickerByStockId.set(s.id, s.ticker);
  }
  for (const snap of rawSnapshots) {
    if (!latestSnapByStockId.has(snap.stock_id)) {
      latestSnapByStockId.set(snap.stock_id, {
        ...snap,
        ticker: tickerByStockId.get(snap.stock_id) ?? "",
      });
    }
  }

  const quarterlyUpdates: QuarterlyUpdate[] = rawUpdates.map((u) => ({
    id: u.id,
    ticker: tickerByStockId.get(u.stock_id) ?? "",
    period: u.period,
    doc_type: u.doc_type,
    filed_date: u.filed_date,
    source_url: u.source_url,
    core_summary_md: u.core_summary_md,
    thesis_impact_json: u.thesis_impact_json,
    is_read: u.is_read,
  }));

  const stocks: StockRecord[] = rawStocks.map((s) => ({
    id: s.id,
    ticker: s.ticker,
    name: s.name,
    status: s.status,
    research_priority: s.research_priority,
    circle_of_competence: s.circle_of_competence,
    industry: s.industry ?? "",
    country: s.country ?? "US",
    tags: s.tags ?? [],
    one_liner: s.one_liner ?? "",
    reference_links: s.reference_links ?? "",
    thesis_json: s.thesis_json ?? {
      main_reasons: [],
      short_thesis: [],
      trust: [],
      worry: [],
      watch: [],
    },
    research_notes_md: s.research_notes_md ?? "",
    notes: rawNotes
      .filter((n) => n.stock_id === s.id)
      .map((n) => ({
        id: n.id,
        title: n.title,
        content_md: n.content_md ?? "",
        sort_order: n.sort_order ?? 0,
        created_at: n.created_at,
        updated_at: n.updated_at,
      })),
    documents: rawDocs
      .filter((d) => d.stock_id === s.id)
      .map((d) => ({
        id: d.id,
        title: d.title,
        doc_type: d.doc_type,
        period: d.period ?? "",
        file_name: d.file_name,
        storage_path: d.storage_path,
        file_size: Number(d.file_size ?? 0),
        mime_type: d.mime_type ?? "",
        created_at: d.created_at,
      })),
    source_links_json: s.source_links_json ?? null,
    todos: rawTodos
      .filter((t) => t.stock_id === s.id)
      .map((t) => ({
        id: t.id,
        title: t.title,
        is_done: t.is_done,
        category: t.category ?? "Research",
      })),
    questions: rawQuestions
      .filter((q) => q.stock_id === s.id)
      .map((q) => ({
        id: q.id,
        question: q.question,
        status: q.status,
        latest_answer: q.latest_answer ?? "",
        source_quarter: q.source_quarter ?? "",
      })),
    target_price: s.target_price,
    target_weight_pct: s.target_weight_pct,
    notion_url: s.notion_url ?? "",
    updated_at: s.updated_at,
    metrics: latestSnapByStockId.get(s.id) ?? null,
    quarterly_updates: quarterlyUpdates.filter((q) => q.ticker === s.ticker),
  }));

  const accounts: AccountRecord[] =
    (accountsRes.data ?? []).length > 0
      ? (accountsRes.data as AccountRecord[])
      : DEFAULT_ACCOUNTS;

  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const overrideMap = new Map<
    string,
    { true_avg_cost: number; reason: string | null }
  >();
  for (const ov of overridesRes.data ?? []) {
    overrideMap.set(
      `${ov.account_id}::${String(ov.ticker).toUpperCase()}`,
      {
        true_avg_cost: Number(ov.true_avg_cost),
        reason: ov.reason ?? "LTCG Harvesting 이전 평단가",
      }
    );
  }

  const holdings: HoldingRecord[] = (holdingsRes.data ?? []).map((h) => {
    const acc = accMap.get(h.account_id);
    const brokerAvg = h.avg_cost != null ? Number(h.avg_cost) : null;
    const ov = overrideMap.get(
      `${h.account_id}::${String(h.ticker).toUpperCase()}`
    );
    return {
      id: h.id,
      account_id: h.account_id,
      broker_name: acc?.broker_name ?? "Unknown",
      account_name: acc?.account_name ?? "",
      account_type: acc?.account_type ?? "other",
      ticker: h.ticker,
      name: h.name ?? h.ticker,
      shares: Number(h.shares ?? 0),
      avg_cost: ov ? ov.true_avg_cost : brokerAvg,
      broker_avg_cost: brokerAvg,
      cost_basis_note: ov ? ov.reason : null,
      market_price: h.market_price != null ? Number(h.market_price) : null,
      market_value: Number(h.market_value ?? 0),
      asset_class: h.asset_class ?? "equity",
    };
  });

  const transactions: AccountTransactionRecord[] = (txsRes.data ?? []).map(
    (t) => {
      const acc = accMap.get(t.account_id);
      return {
        id: t.id,
        account_id: t.account_id,
        broker_name: acc?.broker_name ?? "Unknown",
        account_name: acc?.account_name ?? "",
        external_tx_id: t.external_tx_id,
        ticker: t.ticker,
        tx_type: t.tx_type,
        trade_date: t.trade_date,
        units: Number(t.units ?? 0),
        price: t.price != null ? Number(t.price) : null,
        amount: t.amount != null ? Number(t.amount) : null,
        fee: Number(t.fee ?? 0),
        description: t.description ?? "",
        source: t.source ?? "snaptrade",
      };
    }
  );

  const macro = (macroRes.data?.[0] as MacroSnapshot | undefined) ?? null;

  return {
    mode: "supabase",
    macro,
    stocks,
    accounts,
    holdings,
    transactions,
    news: (newsRes.data ?? []) as NewsItem[],
    quarterly_updates: quarterlyUpdates,
    settings: (settingsRes.data as UserSettings | null) ?? DEFAULT_SETTINGS,
    cache_updated_at: macro?.as_of_date ?? null,
  };
}

export async function getStockByTicker(ticker: string): Promise<{
  stock: StockRecord | null;
  holdings: HoldingRecord[];
  transactions: AccountTransactionRecord[];
  news: NewsItem[];
  settings: UserSettings;
  mode: "supabase" | "local_preview";
}> {
  const data = await getDashboardData();
  const upper = ticker.toUpperCase();
  let stock =
    data.stocks.find((s) => s.ticker.toUpperCase() === upper) ?? null;

  // Fallback: if ticker is not in personal research DB yet, synthesize from 4,798-stock screener_universe
  if (!stock && isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    const { data: uRow } = await sb
      .from("screener_universe")
      .select(
        "ticker, name, sector, industry, price, market_cap_m, roic, fcf_yield, forward_pe, pe_ttm, ev_ebit, gross_margin, operating_margin"
      )
      .eq("ticker", upper)
      .maybeSingle();

    if (uRow) {
      const mcap =
        uRow.market_cap_m != null ? Number(uRow.market_cap_m) * 1e6 : null;
      stock = {
        ticker: upper,
        name: String(uRow.name || upper),
        status: "Not started",
        research_priority: null,
        circle_of_competence: null,
        industry: String(uRow.industry || uRow.sector || ""),
        country: "US",
        tags: uRow.sector ? [String(uRow.sector)] : [],
        one_liner: "",
        reference_links: "",
        thesis_json: {
          main_reasons: [],
          short_thesis: [],
          trust: [],
          worry: [],
          watch: [],
        },
        research_notes_md: "",
        notes: [],
        documents: [],
        source_links_json: null,
        todos: [],
        questions: [],
        target_price: null,
        target_weight_pct: null,
        notion_url: "",
        updated_at: new Date().toISOString(),
        metrics: {
          ticker: upper,
          as_of_date: new Date().toISOString().slice(0, 10),
          price: uRow.price != null ? Number(uRow.price) : null,
          change_pct: null,
          market_cap: mcap,
          roic: uRow.roic != null ? Number(uRow.roic) : null,
          fcf_yield: uRow.fcf_yield != null ? Number(uRow.fcf_yield) : null,
          forward_pe: uRow.forward_pe != null ? Number(uRow.forward_pe) : null,
          trailing_pe: uRow.pe_ttm != null ? Number(uRow.pe_ttm) : null,
          ev_ebit: uRow.ev_ebit != null ? Number(uRow.ev_ebit) : null,
          gross_margin:
            uRow.gross_margin != null ? Number(uRow.gross_margin) : null,
          operating_margin:
            uRow.operating_margin != null ? Number(uRow.operating_margin) : null,
          high_52w: null,
          low_52w: null,
          data_source: "SEC EDGAR + Screener Universe",
        },
        quarterly_updates: [],
      };
    }
  }
  const holdings = data.holdings.filter(
    (h) => h.ticker.toUpperCase() === upper
  );
  const transactions = (data.transactions ?? []).filter(
    (t) => t.ticker.toUpperCase() === upper
  );
  const news = data.news.filter((n) => n.ticker.toUpperCase() === upper);
  return {
    stock,
    holdings,
    transactions,
    news,
    settings: data.settings,
    mode: data.mode,
  };
}

export async function upsertStock(
  payload: Partial<StockRecord> & { ticker: string }
): Promise<StockRecord> {
  const upper = payload.ticker.trim().toUpperCase();

  if (isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    const { data: existing } = await sb
      .from("stocks")
      .select("id")
      .eq("ticker", upper)
      .maybeSingle();

    const row: Record<string, unknown> = { ticker: upper };
    if (payload.name !== undefined) row.name = payload.name;
    if (payload.status !== undefined) row.status = payload.status;
    if (payload.research_priority !== undefined)
      row.research_priority = payload.research_priority;
    if (payload.circle_of_competence !== undefined)
      row.circle_of_competence = payload.circle_of_competence;
    if (payload.industry !== undefined) row.industry = payload.industry;
    if (payload.country !== undefined) row.country = payload.country;
    if (payload.tags !== undefined) row.tags = payload.tags;
    if (payload.one_liner !== undefined) row.one_liner = payload.one_liner;
    if (payload.thesis_json !== undefined) row.thesis_json = payload.thesis_json;
    if (payload.research_notes_md !== undefined)
      row.research_notes_md = payload.research_notes_md;
    if (payload.target_price !== undefined)
      row.target_price = payload.target_price;
    if (payload.target_weight_pct !== undefined)
      row.target_weight_pct = payload.target_weight_pct;

    let stockId = existing?.id;
    if (stockId) {
      await sb.from("stocks").update(row).eq("id", stockId);
    } else {
      row.name = row.name ?? upper;
      const inserted = await sb.from("stocks").insert(row).select("id").single();
      stockId = inserted.data?.id;
    }

    if (stockId && payload.todos !== undefined) {
      await sb.from("stock_todos").delete().eq("stock_id", stockId);
      if (payload.todos.length > 0) {
        await sb.from("stock_todos").insert(
          payload.todos.map((t) => ({
            stock_id: stockId,
            title: t.title,
            is_done: t.is_done,
            category: t.category || "Research",
          }))
        );
      }
    }

    if (stockId && payload.questions !== undefined) {
      await sb.from("stock_questions").delete().eq("stock_id", stockId);
      if (payload.questions.length > 0) {
        await sb.from("stock_questions").insert(
          payload.questions.map((q) => ({
            stock_id: stockId,
            question: q.question,
            status: q.status || "open",
            latest_answer: q.latest_answer || null,
            source_quarter: q.source_quarter || null,
          }))
        );
      }
    }

    const refreshed = await getStockByTicker(upper);
    return refreshed.stock!;
  }

  // Local preview mode
  const state = initLocalState();
  const idx = state.stocks.findIndex((s) => s.ticker.toUpperCase() === upper);
  const now = new Date().toISOString();

  if (idx >= 0) {
    state.stocks[idx] = {
      ...state.stocks[idx],
      ...payload,
      ticker: upper,
      updated_at: now,
    };
  } else {
    state.stocks.unshift({
      ticker: upper,
      name: payload.name || upper,
      status: payload.status || "Not started",
      research_priority: payload.research_priority ?? 3,
      circle_of_competence: payload.circle_of_competence ?? 3,
      industry: payload.industry || "",
      country: payload.country || "US",
      tags: payload.tags || [],
      one_liner: payload.one_liner || "",
      reference_links: payload.reference_links || "",
      thesis_json: payload.thesis_json || {
        main_reasons: [],
        short_thesis: [],
        trust: [],
        worry: [],
        watch: [],
      },
      research_notes_md: payload.research_notes_md || "",
      todos: payload.todos || [],
      questions: payload.questions || [],
      target_price: payload.target_price ?? null,
      target_weight_pct: payload.target_weight_pct ?? null,
      notion_url: "",
      updated_at: now,
    });
  }

  saveLocalState(state);
  return state.stocks[idx >= 0 ? idx : 0];
}

export async function addQuarterlyUpdate(
  update: Omit<QuarterlyUpdate, "id">
): Promise<QuarterlyUpdate> {
  const upper = update.ticker.toUpperCase();
  if (isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    const { data: st } = await sb
      .from("stocks")
      .select("id")
      .eq("ticker", upper)
      .single();
    const { data: inserted, error } = await sb
      .from("quarterly_updates")
      .upsert(
        {
          stock_id: st?.id,
          period: update.period,
          doc_type: update.doc_type,
          filed_date: update.filed_date,
          source_url: update.source_url || null,
          core_summary_md: update.core_summary_md,
          thesis_impact_json: update.thesis_impact_json,
          is_read: update.is_read,
        },
        { onConflict: "stock_id,period,doc_type" }
      )
      .select("*")
      .single();
    if (error) throw error;
    return { ...update, id: inserted.id };
  }

  const state = initLocalState();
  const created: QuarterlyUpdate = { ...update, ticker: upper, id: crypto.randomUUID() };
  state.quarterly_updates = [
    created,
    ...state.quarterly_updates.filter(
      (q) =>
        !(
          q.ticker.toUpperCase() === upper &&
          q.period === update.period &&
          q.doc_type === update.doc_type
        )
    ),
  ];
  saveLocalState(state);
  return created;
}

export async function saveAccountHoldings(
  accountId: string,
  holdings: Array<{
    ticker: string;
    name?: string;
    shares: number;
    avg_cost?: number | null;
    market_price?: number | null;
    market_value: number;
    asset_class?: "equity" | "etf" | "fund" | "cash";
  }>
): Promise<HoldingRecord[]> {
  const now = new Date().toISOString();

  if (isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    await sb.from("holdings").delete().eq("account_id", accountId);
    if (holdings.length > 0) {
      await sb.from("holdings").insert(
        holdings.map((h) => ({
          account_id: accountId,
          ticker: h.ticker.toUpperCase(),
          name: h.name || h.ticker.toUpperCase(),
          shares: h.shares,
          avg_cost: h.avg_cost ?? null,
          market_price: h.market_price ?? null,
          market_value: h.market_value,
          asset_class: h.asset_class || "equity",
          synced_at: now,
        }))
      );
    }
    await sb.from("accounts").update({ last_synced_at: now }).eq("id", accountId);
    const data = await getDashboardData();
    return data.holdings;
  }

  const state = initLocalState();
  const acc = state.accounts.find((a) => a.id === accountId);
  if (!acc) throw new Error("Account not found");
  acc.last_synced_at = now;

  state.holdings = [
    ...state.holdings.filter((h) => h.account_id !== accountId),
    ...holdings.map((h) => ({
      id: crypto.randomUUID(),
      account_id: accountId,
      broker_name: acc.broker_name,
      account_type: acc.account_type,
      ticker: h.ticker.toUpperCase(),
      name: h.name || h.ticker.toUpperCase(),
      shares: h.shares,
      avg_cost: h.avg_cost ?? null,
      market_price: h.market_price ?? null,
      market_value: h.market_value,
      asset_class: h.asset_class || "equity",
    })),
  ];
  saveLocalState(state);
  return state.holdings;
}

export async function updateSettings(
  patch: Partial<UserSettings>
): Promise<UserSettings> {
  if (isSupabaseServerConfigured()) {
    const sb = await createSupabaseServerClient();
    const { data } = await sb
      .from("user_settings")
      .upsert({ id: 1, ...patch })
      .select("*")
      .single();
    return data as UserSettings;
  }
  const state = initLocalState();
  state.settings = { ...state.settings, ...patch };
  saveLocalState(state);
  return state.settings;
}
