import { CourseStudyProfileOnboarding } from "@/components/course-profile/CourseStudyProfileOnboarding";
import { AppShell } from "@/components/layout/AppShell";

export default function SettingsPage() {
  return <AppShell eyebrow="Preferences" title="設定"><CourseStudyProfileOnboarding settings /></AppShell>;
}
