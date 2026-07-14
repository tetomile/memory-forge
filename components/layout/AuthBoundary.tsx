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
    void (async () => {
      // A browser can render the destination before its freshly-issued auth cookie
      // is visible to a new client instance. Keep the protected shell in its loading
      // state while that short hand-off settles, rather than redirecting a valid login.
      for (const delay of [0, 50, 150, 300]) {
        if (delay > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
        }
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;
        // This only controls client navigation. Every data API still validates the
        // caller with auth.getUser() and database RLS remains the authorization boundary.
        if (!error && data.session) {
          setStatus("authenticated");
          return;
        }
      }
      if (active) router.replace("/login?next=/dashboard");
    })();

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
