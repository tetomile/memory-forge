import { AppShell } from "@/components/layout/AppShell";
import { MaterialsList } from "@/components/materials/MaterialsList";

export default function MaterialsPage() {
  return (
    <AppShell eyebrow="Library" title="教材とPDF">
      <MaterialsList />
    </AppShell>
  );
}
