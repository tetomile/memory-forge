import { AuthBoundary } from "@/components/layout/AuthBoundary";

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return <AuthBoundary>{children}</AuthBoundary>;
}
