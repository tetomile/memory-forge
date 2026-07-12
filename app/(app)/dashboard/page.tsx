import { AppShell } from "@/components/layout/AppShell";
import { DashboardOverview } from "@/components/review/DashboardOverview";

export default function DashboardPage() {
  return (
    <AppShell eyebrow="Daily focus" title="今日、何を覚える？">
      <DashboardOverview />
    </AppShell>
  );
}
