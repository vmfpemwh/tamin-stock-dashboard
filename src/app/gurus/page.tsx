import { isSupabaseServerConfigured } from "@/lib/supabase/server";
import { AppShell } from "@/components/AppShell";
import { GurusDirectory } from "@/components/GurusDirectory";

export const dynamic = "force-dynamic";

export default function GurusPage() {
  const mode = isSupabaseServerConfigured() ? "supabase" : "local_preview";
  return (
    <AppShell mode={mode}>
      <GurusDirectory />
    </AppShell>
  );
}
