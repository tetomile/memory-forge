import { KnowledgeList } from "@/components/knowledge/KnowledgeList";
import { AppShell } from "@/components/layout/AppShell";

export default function KnowledgePage() {
  return (
    <AppShell eyebrow="Knowledge map" title="知識項目">
      <KnowledgeList />
    </AppShell>
  );
}
