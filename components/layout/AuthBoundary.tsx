"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type AuthStatus = "setup" | "checking" | "authenticated";

export function AuthBoundary({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<AuthStatus>(() =>
    createClient() ? "checking" : "setup",
  );

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;

    let active = true;
    void supabase.auth.getUser().then(({ data, error }) => {
      if (!active) return;
      if (error || !data.user) {
        router.replace("/login?next=/dashboard");
        return;
      }
      setStatus("authenticated");
    });

    return () => {
      active = false;
    };
  }, [router]);

  if (status === "checking") {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--paper)]">
        <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
          <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />
          セッションを確認しています
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
