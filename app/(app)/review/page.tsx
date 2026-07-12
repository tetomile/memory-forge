import { AppShell } from "@/components/layout/AppShell";
import { StudyWorkspace } from "@/components/review/StudyWorkspace";
export default function ReviewPage() {
  return <AppShell eyebrow="Active recall" title="今日の復習"><StudyWorkspace /></AppShell>;
}
