import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { listPropertiesFn, registerPropertyFn } from "@/lib/homeflow.functions";
import { confidenceLabel } from "@/lib/heartbeat4";

export const Route = createFileRoute("/_authenticated/home/")({
  head: () => ({
    meta: [
      { title: "Your home twin — Hometradesco" },
      {
        name: "description",
        content:
          "Register a property and open its living twin: street view evidence, editable rooms, and real material selections.",
      },
      { property: "og:title", content: "Your home twin — Hometradesco" },
      {
        property: "og:description",
        content: "A live model of your home you can edit, material by material.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomeIndex,
});

function HomeIndex() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listProperties = useServerFn(listPropertiesFn);
  const registerProperty = useServerFn(registerPropertyFn);
  const [address, setAddress] = useState("");

  const properties = useQuery({
    queryKey: ["properties"],
    queryFn: () => listProperties(),
  });

  const register = useMutation({
    mutationFn: (value: string) => registerProperty({ data: { address: value } }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["properties"] });
      toast.success("Home registered", { description: result.formattedAddress });
      navigate({ to: "/home/$propertyId", params: { propertyId: result.propertyId } });
    },
    onError: (error: Error) => toast.error("Could not register that address", { description: error.message }),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (address.trim().length < 6) return;
    register.mutate(address.trim());
  }

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-5xl px-6 py-16">
        <h1 className="font-serif text-4xl md:text-5xl tracking-tight">Your homes</h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          Give us an address and we pull the most recent street view and aerial imagery we can find, then stand up a
          first model of the home. You correct it from there — every correction is remembered.
        </p>

        <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-3 sm:flex-row">
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="12 Example Street, Suburb, State"
            aria-label="Property address"
            className="flex-1 rounded-md border border-border bg-card px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            type="submit"
            disabled={register.isPending}
            className="rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {register.isPending ? "Finding the home…" : "Register home"}
          </button>
        </form>

        <div className="mt-14">
          {properties.isLoading && <p className="text-sm text-muted-foreground">Loading your homes…</p>}
          {properties.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">No homes yet. Register one above to open the twin.</p>
          )}
          <ul className="grid gap-4 sm:grid-cols-2">
            {(properties.data ?? []).map((property) => (
              <li key={property.id}>
                <Link
                  to="/home/$propertyId"
                  params={{ propertyId: property.id }}
                  className="block rounded-lg border border-border bg-card p-6 transition-colors hover:border-primary/60"
                >
                  <p className="font-serif text-xl">{property.display_name ?? "Home"}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{property.formatted_address}</p>
                  <p className="mt-4 text-xs uppercase tracking-wide text-muted-foreground">
                    {confidenceLabel(property.confidence ?? 0)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}