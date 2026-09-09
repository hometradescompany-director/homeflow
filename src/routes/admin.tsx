import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

type PropertyRow = {
  id: string;
  created_at: string;
  display_name: string | null;
  formatted_address: string;
  owner_id: string | null;
  share_token: string | null;
  confidence: number;
};

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Walkthroughs — Hometradesco admin" },
      { name: "description", content: "Every property walkthrough that has come through Home Flow." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

function AdminPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [rows, setRows] = useState<PropertyRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState<string>("");

  useEffect(() => {
    let mounted = true;

    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        navigate({ to: "/login" });
        return;
      }
      if (!mounted) return;
      setEmail(userData.user.email ?? "");

      const { data: roleRows, error: roleErr } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userData.user.id)
        .eq("role", "admin");

      if (roleErr) {
        setError(roleErr.message);
        setLoading(false);
        return;
      }
      if (!roleRows || roleRows.length === 0) {
        setAuthorized(false);
        setLoading(false);
        return;
      }
      setAuthorized(true);

      const { data, error: rowErr } = await supabase
        .from("properties")
        .select("id, created_at, display_name, formatted_address, owner_id, share_token, confidence")
        .order("created_at", { ascending: false })
        .limit(200);

      if (rowErr) setError(rowErr.message);
      else setRows((data ?? []) as PropertyRow[]);
      setLoading(false);
    }

    load();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) navigate({ to: "/login" });
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-12">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-serif text-3xl text-foreground">Walkthroughs</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {email && <>Signed in as {email}. </>}
              Every property that has come through the Home Flow walk, guest or signed in.
            </p>
          </div>
          <button onClick={signOut} className="text-sm text-muted-foreground hover:text-foreground underline">
            Sign out
          </button>
        </div>

        {loading && <p className="mt-12 text-sm text-muted-foreground">Loading…</p>}

        {!loading && !authorized && (
          <div className="mt-12 rounded-lg border border-border bg-card p-8">
            <h2 className="font-serif text-xl text-foreground">Access pending</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account doesn&apos;t have admin access yet. Ask an existing admin to grant your account
              the <code className="px-1 rounded bg-muted">admin</code> role, then refresh.
            </p>
            <div className="mt-4">
              <Link to="/" className="text-sm underline">Back to site</Link>
            </div>
          </div>
        )}

        {!loading && authorized && (
          <div className="mt-8">
            {error && <p className="text-sm text-destructive mb-4">{error}</p>}
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No walkthroughs yet.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">When</th>
                      <th className="px-4 py-3">Property</th>
                      <th className="px-4 py-3">Session</th>
                      <th className="px-4 py-3">Shared</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((row) => (
                      <tr key={row.id} className="align-top">
                        <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                          {new Date(row.created_at).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{row.display_name ?? "Unnamed"}</div>
                          <div className="text-xs text-muted-foreground">{row.formatted_address}</div>
                        </td>
                        <td className="px-4 py-3 text-foreground">
                          {row.owner_id ? "Signed in" : "Guest"}
                        </td>
                        <td className="px-4 py-3">
                          {row.share_token ? (
                            <Link
                              to="/shared/$token"
                              params={{ token: row.share_token }}
                              className="text-primary underline"
                            >
                              Open link
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
