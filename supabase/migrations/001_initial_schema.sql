-- ============================================================
-- Tamin Personal Stock Dashboard - Supabase Initial Schema
-- Single-owner personal investment OS with RLS lock
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. Stocks (Master table: Holdings, In Research, Watchlist, Sold)
create table if not exists public.stocks (
  id uuid primary key default gen_random_uuid(),
  ticker text not null unique,
  name text not null,
  status text not null default 'Not started'
    check (status in ('Holding', 'In Research', 'Not started', 'Sold')),
  research_priority smallint check (research_priority between 1 and 5),
  circle_of_competence smallint check (circle_of_competence between 1 and 5),
  industry text,
  country text default 'US',
  tags text[] not null default '{}',
  one_liner text,
  reference_links text,
  thesis_json jsonb not null default '{
    "main_reasons": [],
    "short_thesis": [],
    "trust": [],
    "worry": [],
    "watch": []
  }'::jsonb,
  research_notes_md text not null default '',
  target_price numeric(14, 4),
  target_weight_pct numeric(5, 2),
  notion_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_stocks_status on public.stocks(status);
create index if not exists idx_stocks_ticker on public.stocks(ticker);

-- 2. Stock Research To-Dos ("더 리서치해야 하는 부분")
create table if not exists public.stock_todos (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.stocks(id) on delete cascade,
  title text not null,
  is_done boolean not null default false,
  category text default 'Research',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_stock_todos_stock on public.stock_todos(stock_id);

-- 3. Open Questions (미해결 핵심 질문 / 어닝콜 확인 대상)
create table if not exists public.stock_questions (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.stocks(id) on delete cascade,
  question text not null,
  status text not null default 'open' check (status in ('open', 'answered', 'dodged')),
  latest_answer text,
  source_quarter text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_stock_questions_stock on public.stock_questions(stock_id);

-- 4. Quarterly Updates (10-Q / 10-K / 8-K / Earnings Call + Thesis Comparison)
create table if not exists public.quarterly_updates (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.stocks(id) on delete cascade,
  period text not null,              -- e.g. '2026 Q3'
  doc_type text not null,            -- '10-Q' | '10-K' | '8-K' | 'earnings_call'
  filed_date date,
  source_url text,
  raw_storage_path text,
  core_summary_md text not null default '',
  thesis_impact_json jsonb not null default '{
    "verdict": "유지",
    "trust_checks": [],
    "worry_checks": [],
    "watch_triggers": [],
    "question_updates": [],
    "one_off_items": []
  }'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (stock_id, period, doc_type)
);

create index if not exists idx_quarterly_updates_stock_date
  on public.quarterly_updates(stock_id, filed_date desc);

-- 5. Financial Snapshots (ROIC, FCF Yield, Forward P/E, EV/EBIT, Price)
create table if not exists public.financial_snapshots (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.stocks(id) on delete cascade,
  as_of_date date not null,
  price numeric(14, 4),
  change_pct numeric(8, 4),
  market_cap numeric(20, 2),
  roic numeric(8, 4),
  fcf_yield numeric(8, 4),
  forward_pe numeric(10, 4),
  trailing_pe numeric(10, 4),
  ev_ebit numeric(10, 4),
  gross_margin numeric(8, 4),
  operating_margin numeric(8, 4),
  high_52w numeric(14, 4),
  low_52w numeric(14, 4),
  history_json jsonb not null default '[]'::jsonb,
  data_source text not null default 'free',
  created_at timestamptz not null default now(),
  unique (stock_id, as_of_date)
);

create index if not exists idx_financial_snapshots_stock_date
  on public.financial_snapshots(stock_id, as_of_date desc);

-- 6. Brokerage Accounts (Fidelity, Vanguard 401k, Merrill Lynch 401k)
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  broker_name text not null,         -- 'Fidelity' | 'Vanguard' | 'Merrill Lynch'
  account_name text not null,
  account_type text not null check (account_type in ('individual', '401k', 'ira', 'other')),
  sync_mode text not null default 'csv' check (sync_mode in ('snaptrade', 'csv', 'manual')),
  external_account_id text,
  cash_balance numeric(16, 2) not null default 0,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. Holdings (Synced positions from SnapTrade or 401k CSV)
create table if not exists public.holdings (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  ticker text not null,
  name text,
  shares numeric(18, 6) not null default 0,
  avg_cost numeric(14, 4),
  market_price numeric(14, 4),
  market_value numeric(16, 2),
  asset_class text not null default 'equity' check (asset_class in ('equity', 'etf', 'fund', 'cash')),
  synced_at timestamptz not null default now(),
  unique (account_id, ticker)
);

create index if not exists idx_holdings_ticker on public.holdings(ticker);

-- 8. Macro Snapshots (CNN Fear & Greed, VIX, S&P500, US10Y)
create table if not exists public.macro_snapshots (
  as_of_date date primary key,
  fear_greed_score numeric(6, 2),
  fear_greed_rating text,
  fear_greed_prev_week numeric(6, 2),
  vix_close numeric(8, 2),
  vix_change_pct numeric(8, 4),
  sp500_close numeric(12, 2),
  sp500_change_pct numeric(8, 4),
  us10y_yield numeric(6, 3),
  raw_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 9. Stock News (Finnhub + SEC 8-K + Yahoo)
create table if not exists public.stock_news (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid references public.stocks(id) on delete cascade,
  ticker text not null,
  title text not null,
  summary text,
  source text,
  url text not null unique,
  category text not null default 'news' check (category in ('news', 'sec_filing', 'earnings')),
  published_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_news_ticker_pub
  on public.stock_news(ticker, published_at desc);

-- 10. User Rules & Settings (3% research cap, 18% conviction cap, VIX alert thresholds)
create table if not exists public.user_settings (
  id smallint primary key default 1 check (id = 1),
  research_max_weight_pct numeric(5, 2) not null default 3.0,
  conviction_target_weight_pct numeric(5, 2) not null default 18.0,
  max_single_weight_pct numeric(5, 2) not null default 30.0,
  vix_alert_threshold numeric(6, 2) not null default 25.0,
  fear_greed_buy_zone numeric(6, 2) not null default 30.0,
  updated_at timestamptz not null default now()
);

insert into public.user_settings (id) values (1) on conflict (id) do nothing;

-- Updated_at trigger
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_stocks_updated_at on public.stocks;
create trigger trg_stocks_updated_at
  before update on public.stocks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_stock_todos_updated_at on public.stock_todos;
create trigger trg_stock_todos_updated_at
  before update on public.stock_todos
  for each row execute function public.set_updated_at();

drop trigger if exists trg_stock_questions_updated_at on public.stock_questions;
create trigger trg_stock_questions_updated_at
  before update on public.stock_questions
  for each row execute function public.set_updated_at();

-- ============================================================
-- Row Level Security (Single-owner strict lock)
-- Disable public signups in Supabase Auth -> Providers -> Email
-- ============================================================
do $$
declare
  tbl text;
begin
  for tbl in
    select unnest(array[
      'stocks', 'stock_todos', 'stock_questions', 'quarterly_updates',
      'financial_snapshots', 'accounts', 'holdings', 'macro_snapshots',
      'stock_news', 'user_settings'
    ])
  loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "Authenticated owner full access" on public.%I;', tbl);
    execute format(
      'create policy "Authenticated owner full access" on public.%I for all to authenticated using (true) with check (true);',
      tbl
    );
  end loop;
end $$;
