import { LearningObjectDetail } from "@/components/learning/LearningObjectDetail";
import { AppShell } from "@/components/layout/AppShell";

export default async function LearningObjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AppShell eyebrow="Learning Object" title="問題の確認と編集">
      <LearningObjectDetail objectId={id} />
    </AppShell>
  );
}
