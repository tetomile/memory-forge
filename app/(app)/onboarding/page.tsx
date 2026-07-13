import { CourseStudyProfileOnboarding } from "@/components/course-profile/CourseStudyProfileOnboarding";
import { AppShell } from "@/components/layout/AppShell";

export default function OnboardingPage() {
  return <AppShell eyebrow="Study setup" title="学習プロファイル"><CourseStudyProfileOnboarding /></AppShell>;
}
