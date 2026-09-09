/**
 * A gate, not a lock. The real boundary is the role check inside each server
 * function; this only spares an unauthorised visitor a screen of failed
 * requests and tells them plainly where they stand.
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getAdminAccess } from "@/lib/auth/admin.functions";

export function AdminGate({ children }: { children: React.ReactNode }) {
  const check = useServerFn(getAdminAccess);
  const access = useQuery({
    queryKey: ["admin-access"],
    queryFn: async () => {
      try {
        return await check();
      } catch {
        return { isAdmin: false, reason: "signed_out" as const };
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  if (access.isLoading) {
    return <p className="text-sm text-muted-foreground">Checking your access…</p>;
  }

  if (!access.data?.isAdmin) {
    const reason = access.data?.reason;
    return (
      <div className="rounded-lg border border-border/60 p-6">
        <p className="text-sm font-medium">This panel is for administrators.</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {reason === "not_admin"
            ? "Your account is signed in but does not hold the administrator role. Ask an administrator to add it."
            : reason === "check_failed"
              ? "Your access could not be confirmed just now. Try again shortly."
              : "Sign in with an administrator account to continue."}
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
