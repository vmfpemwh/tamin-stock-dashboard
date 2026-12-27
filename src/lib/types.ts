export type StockStatus = "Holding" | "In Research" | "Not started" | "Sold";

export interface ShortThesisItem {
  bear_case: string;
  rebuttal: string;
}

export interface ThesisData {
  main_reasons: string[];
  short_thesis: ShortThesisItem[];
  trust: string[];
  worry: string[];
  watch: string[];
}

export interface StockTodo {
  id: string;
  title: string;
  is_done: boolean;
  category: string;
}

export interface StockQuestion {
  id: string;
  question: string;
  status: "open" | "answered" | "dodged";
  latest_answer: string;
  source_quarter: string;
}

export interface StockNote {
  id: string;
  title: string;
  content_md: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StockDocument {
  id: string;
  title: string;
  doc_type: "10-K" | "10-Q" | "8-K" | "earnings_call" | "presentation" | "other";
  period: string;
  file_name: string;
  storage_path: string;
  file_size: number;
  mime_type: string;
  created_at: string;
  download_url?: string;
}

export interface SourceLinkItem {
  label: string;
  date: string;
  form: string;
  url: string;
  note?: string;
}

export interface SourceLinksPayload {
  fetched_at: string;
  sec_cik?: string;
  ten_k: SourceLinkItem[];
  ten_q: SourceLinkItem[];
  eight_k: SourceLinkItem[];
  earnings_calls: SourceLinkItem[];
  roic_transcripts_url: string;
}

export interface FiveYearMetricPoint {
  year: string;
  roic: number | null;
  operating_margin: number | null;
  revenue_m: number | null;
  eps: number | null;
  operating_income_m: number | null;
  fcf_m: number | null;
  debt_to_equity: number | null;
}

export interface ThesisImpact {
  verdict: "유지" | "강화" | "주의" | "훼손";
  trust_checks: { item: string; status: string; evidence: string }[];
  worry_checks: { item: string; status: string; evidence: string }[];
  watch_triggers: { item: string; triggered: boolean; detail: string }[];
  question_updates: { question: string; answered: boolean; note: string }[];
  one_off_items: string[];
}

export interface QuarterlyUpdate {
  id: string;
  ticker: string;
  period: string;
  doc_type: "10-Q" | "10-K" | "8-K" | "earnings_call";
  filed_date: string;
  source_url?: string;
  core_summary_md: string;
  thesis_impact_json: ThesisImpact;
  is_read: boolean;
}

export interface FinancialSnapshot {
  ticker: string;
  as_of_date: string;
  price: number | null;
  change_pct: number | null;
  market_cap: number | null;
  roic: number | null;
  fcf_yield: number | null;
  forward_pe: number | null;
  trailing_pe: number | null;
  ev_ebit: number | null;
  gross_margin: number | null;
  operating_margin: number | null;
  high_52w: number | null;
  low_52w: number | null;
  history_json?: FiveYearMetricPoint[];
  data_source: string;
}

export interface StockRecord {
  id?: string;
  ticker: string;
  name: string;
  status: StockStatus;
  research_priority: number | null;
  circle_of_competence: number | null;
  industry: string;
  country: string;
  tags: string[];
  one_liner: string;
  reference_links: string;
  thesis_json: ThesisData;
  research_notes_md: string;
  notes?: StockNote[];
  documents?: StockDocument[];
  source_links_json?: SourceLinksPayload | null;
  todos: StockTodo[];
  questions: StockQuestion[];
  target_price: number | null;
  target_weight_pct: number | null;
  notion_url: string;
  updated_at: string;
  metrics?: FinancialSnapshot | null;
  quarterly_updates?: QuarterlyUpdate[];
}

export interface MacroSeriesPoint {
  date: string;
  value: number;
}

export interface MacroSnapshot {
  as_of_date: string;
  fear_greed_score: number | null;
  fear_greed_rating: string | null;
  fear_greed_prev_week: number | null;
  vix_close: number | null;
  vix_change_pct: number | null;
  sp500_close: number | null;
  sp500_change_pct: number | null;
  us10y_yield: number | null;
  us10y_change_bps?: number | null;
  fetched_at?: string;
}

export interface MacroHistoryPayload {
  snapshot: MacroSnapshot;
  fear_greed_series: MacroSeriesPoint[];
  vix_series: MacroSeriesPoint[];
  sp500_series: MacroSeriesPoint[];
  us10y_series: MacroSeriesPoint[];
  sources?: {
    fear_greed: string;
    vix: string;
    sp500: string;
    us10y: string;
  };
  updated_timestamps?: {
    fear_greed: string | null;
    vix: string | null;
    vix_trade_date: string | null;
    sp500_trade_date: string | null;
    us10y_trade_date: string | null;
  };
}

export interface NewsItem {
  ticker: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  category: "news" | "sec_filing" | "earnings";
  published_at: string;
}

export interface AccountRecord {
  id: string;
  broker_name: string;
  account_name: string;
  account_type: "individual" | "401k" | "ira" | "other";
  sync_mode: "snaptrade" | "csv" | "manual";
  external_account_id?: string | null;
  cash_balance: number;
  last_synced_at: string | null;
}

export interface HoldingRecord {
  id: string;
  account_id: string;
  broker_name: string;
  account_name?: string;
  account_type: "individual" | "401k" | "ira" | "other";
  ticker: string;
  name: string;
  shares: number;
  avg_cost: number | null;
  broker_avg_cost?: number | null;
  cost_basis_note?: string | null;
  market_price: number | null;
  market_value: number;
  asset_class: "equity" | "etf" | "fund" | "cash";
}

export interface AccountTransactionRecord {
  id: string;
  account_id: string;
  broker_name?: string;
  account_name?: string;
  external_tx_id: string;
  ticker: string;
  tx_type: "BUY" | "SELL" | "DIVIDEND" | "SPLIT" | "OTHER";
  trade_date: string;
  units: number;
  price: number | null;
  amount: number | null;
  fee: number;
  description: string;
  source: "snaptrade" | "csv" | "manual";
}

export interface UserSettings {
  research_max_weight_pct: number;
  conviction_target_weight_pct: number;
  max_single_weight_pct: number;
  vix_alert_threshold: number;
  fear_greed_buy_zone: number;
}

export interface DashboardPayload {
  mode: "supabase" | "local_preview";
  macro: MacroSnapshot | null;
  stocks: StockRecord[];
  accounts: AccountRecord[];
  holdings: HoldingRecord[];
  transactions?: AccountTransactionRecord[];
  news: NewsItem[];
  quarterly_updates: QuarterlyUpdate[];
  settings: UserSettings;
  cache_updated_at: string | null;
}
