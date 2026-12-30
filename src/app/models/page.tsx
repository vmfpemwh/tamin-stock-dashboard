import { isSupabaseServerConfigured } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";
import { ModelHub } from "@/components/ModelHub";

export const dynamic = "force-dynamic";

export default function ModelsPage() {
  const mode = isSupabaseServerConfigured() ? "supabase" : "local_preview";
  return (
    <AppShell mode={mode}>
      <ModelHub />
    </AppShell>
  );
}
