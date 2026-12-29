import { getDashboardData } from "@/lib/store";
import { AppShell } from "@/components/AppShell";
import {
  ArchiveSetRow,
  SavedScreenRow,
  StockScreener,
} from "@/components/StockScreener";
import {
  createSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ScreenerPage() {
  const data = await getDashboardData();

  let savedScreens: SavedScreenRow[] = [];
  let sectors: string[] = [];
  let archiveSets: ArchiveSetRow[] = [];

  if (isSupabaseServerConfigured()) {
    try {
      const sb = await createSupabaseServerClient();
      const [{ data: sRows }, { data: secRows }, { data: setRows }] =
        await Promise.all([
          sb
            .from("saved_screens")
            .select("id, name, config_json, updated_at")
            .order("created_at", { ascending: true }),
          sb
            .from("screener_universe")
            .select("sector")
            .not("sector", "is", null)
            .limit(5000),
          sb
            .from("screener_archive_sets")
            .select("*")
            .order("created_at", { ascending: false }),
        ]);

      savedScreens = (sRows ?? []) as SavedScreenRow[];
      sectors = Array.from(
        new Set(
          (secRows ?? [])
            .map((r: { sector: string | null }) => r.sector)
            .filter(Boolean) as string[]
        )
      ).sort();
      archiveSets = (setRows ?? []) as ArchiveSetRow[];
    } catch {
      savedScreens = [];
    }
  }

  const userStockStatus: Record<string, string> = {};
  for (const s of data.stocks) {
    userStockStatus[s.ticker.toUpperCase()] = s.status;
  }

  return (
    <AppShell mode={data.mode}>
      <StockScreener
        initialSavedScreens={savedScreens}
        availableSectors={sectors}
        initialUserStockStatus={userStockStatus}
        initialArchiveSets={archiveSets}
      />
    </AppShell>
  );
}
