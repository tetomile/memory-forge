import { LearningObjectList } from "@/components/learning/LearningObjectList";
import { AppShell } from "@/components/layout/AppShell";

export default function QuestionsPage() {
  return (
    <AppShell eyebrow="Active recall" title="生成問題">
      <LearningObjectList />
    </AppShell>
  );
}
