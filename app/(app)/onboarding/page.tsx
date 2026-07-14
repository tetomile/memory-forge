import { AppShell } from "@/components/layout/AppShell";
import { ActivationOnboarding } from "@/components/onboarding/ActivationOnboarding";

export default function OnboardingPage() {
  return <AppShell eyebrow="First learning set" title="最初の学習を始める"><ActivationOnboarding /></AppShell>;
}
