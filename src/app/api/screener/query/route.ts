import { NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  FilterOperator,
  SCREENER_METRIC_MAP,
  ScreenerFilter,
} from "@/lib/screener-metrics";

const ALLOWED_SORT_TEXT = new Set(["ticker", "name", "sector", "exchange"]);

function isValidMetricCol(key: string): boolean {
  return SCREENER_METRIC_MAP.has(key);
}

function buildPostgrestOrExpr(f: ScreenerFilter): string | null {
  if (!isValidMetricCol(f.metric)) return null;
  const v1 = Number(f.value);
  if (!Number.isFinite(v1)) return null;
  switch (f.op) {
    case ">":
      return `${f.metric}.gt.${v1}`;
    case ">=":
      return `${f.metric}.gte.${v1}`;
    case "<":
      return `${f.metric}.lt.${v1}`;
    case "<=":
      return `${f.metric}.lte.${v1}`;
    case "=":
      return `${f.metric}.eq.${v1}`;
    case "!=":
      return `${f.metric}.neq.${v1}`;
    case "between": {
      const v2 = Number(f.value2);
      if (!Number.isFinite(v2)) return null;
      const lo = Math.min(v1, v2);
      const hi = Math.max(v1, v2);
      return `and(${f.metric}.gte.${lo},${f.metric}.lte.${hi})`;
    }
    default:
      return null;
  }
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase가 설정되어 있지 않습니다.", rows: [] },
      { status: 400 }
    );
  }

  const body = (await req.json()) as {
    matchMode?: "all" | "any";
    sectors?: string[];
    exchanges?: string[];
    search?: string;
    filters?: ScreenerFilter[];
    sortBy?: string;
    sortDir?: "asc" | "desc";
    page?: number;
    pageSize?: number;
  };

  const matchMode = body.matchMode === "any" ? "any" : "all";
  const sectors = (body.sectors ?? []).filter(Boolean);
  const exchanges = (body.exchanges ?? []).filter(Boolean);
  const search = (body.search ?? "").trim();
  const rawFilters = Array.isArray(body.filters) ? body.filters : [];
  const validFilters = rawFilters.filter(
    (f) =>
      f &&
      isValidMetricCol(f.metric) &&
      Number.isFinite(Number(f.value))
  );

  const sortBy =
    body.sortBy &&
    (isValidMetricCol(body.sortBy) || ALLOWED_SORT_TEXT.has(body.sortBy))
      ? body.sortBy
      : "market_cap_m";
  const ascending = body.sortDir === "asc";
  const page = Math.max(1, Number(body.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(body.pageSize) || 30));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  try {
    const sb = await createSupabaseServerClient();

    // Total universe count + metadata
    const { count: totalUniverse } = await sb
      .from("screener_universe")
      .select("ticker", { count: "exact", head: true });

    let query = sb.from("screener_universe").select("*", { count: "exact" });

    if (sectors.length > 0) {
      query = query.in("sector", sectors);
    }
    if (exchanges.length > 0) {
      query = query.in("exchange", exchanges);
    }
    if (search) {
      const safeSearch = search.replace(/[%_,()]/g, "");
      if (safeSearch) {
        query = query.or(
          `ticker.ilike.%${safeSearch}%,name.ilike.%${safeSearch}%`
        );
      }
    }

    if (validFilters.length > 0) {
      if (matchMode === "all") {
        for (const f of validFilters) {
          const v1 = Number(f.value);
          const op: FilterOperator = f.op;
          if (op === ">") query = query.gt(f.metric, v1);
          else if (op === ">=") query = query.gte(f.metric, v1);
          else if (op === "<") query = query.lt(f.metric, v1);
          else if (op === "<=") query = query.lte(f.metric, v1);
          else if (op === "=") query = query.eq(f.metric, v1);
          else if (op === "!=") query = query.neq(f.metric, v1);
          else if (op === "between" && Number.isFinite(Number(f.value2))) {
            const lo = Math.min(v1, Number(f.value2));
            const hi = Math.max(v1, Number(f.value2));
            query = query.gte(f.metric, lo).lte(f.metric, hi);
          }
        }
      } else {
        const exprs = validFilters
          .map(buildPostgrestOrExpr)
          .filter(Boolean) as string[];
        if (exprs.length > 0) {
          query = query.or(exprs.join(","));
        }
      }
    }

    query = query
      .order(sortBy, { ascending, nullsFirst: false })
      .range(from, to);

    const { data, count, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const updatedAt =
      data && data.length > 0 ? data[0].metrics_updated_at ?? null : null;

    return NextResponse.json({
      totalUniverse: totalUniverse ?? 0,
      matchedCount: count ?? 0,
      page,
      pageSize,
      updatedAt,
      rows: data ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "스크리너 조회 중 오류가 발생했습니다.",
      },
      { status: 500 }
    );
  }
}
