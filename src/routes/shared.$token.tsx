import { createFileRoute, Link } from "@tanstack/react-router";

import { CosmicBreadcrumb } from "@/components/cosmic-breadcrumb";
import { sharedWalkFn } from "@/lib/demo.functions";
import {
  observationKindOf,
  observationTrust,
  pathwayTierOf,
  type RoomObservation,
} from "@/lib/room-intel";

type TradeGroup = {
  trade: string;
  supplier: string;
  lines: { id: string; materialName: string; location: string }[];
};

export const Route = createFileRoute("/shared/$token")({
  loader: async ({ params }) => {
    // A dead link is a normal outcome for a shared page, not an error state.
    return { walk: await sharedWalkFn({ data: { token: params.token } }) };
  },
  head: ({ loaderData }) => {
    if (!loaderData?.walk) {
      return {
        meta: [{ title: "Walkthrough unavailable — Home Flow" }, { name: "robots", content: "noindex" }],
      };
    }
    const shared = loaderData.walk;
    const place = shared.property.displayName ?? shared.property.formattedAddress;
    const title = `${shared.room?.label ?? "Property"} at ${place} — Home Flow`;
    const description = shared.pathway
      ? `${pathwayTierOf(shared.pathway.pathway_tier).label}: ${shared.pathway.intent}`
      : "What we noticed in this space, and the way forward chosen for it.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "article" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "robots", content: "noindex" },
      ],
    };
  },
  errorComponent: () => <Unavailable message="This walkthrough could not be opened." />,
  notFoundComponent: () => <Unavailable message="This link is no longer valid." />,
  component: SharedWalk,
});

function Unavailable({ message }: { message: string }) {
  return (
    <main className="mx-auto w-full max-w-xl px-5 py-20 text-center">
      <h1 className="text-2xl font-semibold">Nothing to show here</h1>
      <p className="mt-3 text-sm text-muted-foreground">{message}</p>
      <Link to="/start" className="mt-6 inline-block text-sm underline">
        Read a room of your own
      </Link>
    </main>
  );
}

function SharedWalk() {
  const { walk } = Route.useLoaderData();
  if (!walk) return <Unavailable message="This link is no longer valid." />;
  const place = walk.property.displayName ?? walk.property.formattedAddress;
  const tier = walk.pathway ? pathwayTierOf(walk.pathway.pathway_tier) : null;

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-10">
      <CosmicBreadcrumb
        className="mb-8"
        trail={{
          property: place,
          room: walk.room?.label ? `Room — ${walk.room.label}` : null,
          observation: walk.observations[0] ? `Observation — ${walk.observations[0].statement}` : null,
          recommendation: tier ? `Recommendation — ${tier.label}` : null,
        }}
      />

      <header>
        <h1 className="text-3xl font-semibold tracking-tight">
          {walk.room?.label ?? "This property"} — {place}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{walk.property.formattedAddress}</p>
      </header>

      {walk.hero?.url && (
        <figure className="mt-6 overflow-hidden rounded-lg border border-border">
          <img
            src={walk.hero.url}
            alt={`${walk.room?.label ?? "The property"} at ${place}`}
            className="block w-full object-cover"
          />
          <figcaption className="border-t border-border bg-card px-4 py-2 text-xs text-muted-foreground">
            {walk.hero.source === "ai_render"
              ? `Concept view of the ${tier?.label.toLowerCase() ?? "chosen"} option, anchored to the real space.`
              : "The space as it stands today."}
          </figcaption>
        </figure>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-medium">What we noticed</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Each line carries the evidence it came from and how confident it is. Nothing here is stated as
          fact.
        </p>
        <ul className="mt-4 space-y-3">
          {(walk.observations as RoomObservation[]).map((observation) => (
            <li key={observation.id} className="flex gap-3 rounded-lg border border-border bg-card p-3">
              {observation.sourceUrl && (
                <img
                  src={observation.sourceUrl}
                  alt={`The frame this observation came from: ${observation.statement}`}
                  loading="lazy"
                  className="h-16 w-16 shrink-0 rounded-md object-cover"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <span>{observationKindOf(observation.observation_kind).label}</span>
                  <span aria-hidden>·</span>
                  <span>{observationTrust(observation)}</span>
                </div>
                <p className="mt-1 text-sm">{observation.statement}</p>
                <p className="mt-1 text-xs text-muted-foreground">Basis: {observation.basis}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {walk.pathway && (
        <section className="mt-10">
          <h2 className="text-lg font-medium">The way forward — {tier?.label}</h2>
          <p className="mt-2 text-sm">{walk.pathway.intent}</p>
          <p className="mt-2 text-sm text-muted-foreground">{walk.pathway.scope_summary}</p>
          <p className="mt-1 text-sm text-muted-foreground">{walk.pathway.indicative_effort}</p>

          {walk.trades.length > 0 && (
            <div className="mt-5 rounded-lg border border-border bg-card p-4">
              <h3 className="text-sm font-medium">Roughly what it involves</h3>
              <dl className="mt-3 space-y-2">
                {(walk.trades as TradeGroup[]).map((trade) => (
                  <div key={`${trade.trade}-${trade.supplier}`} className="text-xs">
                    <dt className="font-medium">
                      {trade.trade} — {trade.supplier}
                    </dt>
                    <dd className="text-muted-foreground">
                      {trade.lines.map((line) => `${line.materialName} (${line.location})`).join(", ")}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </section>
      )}

      <footer className="mt-12 border-t border-border pt-6 text-sm">
        <Link to="/start" className="underline">
          Read a room of your own
        </Link>
      </footer>
    </main>
  );
}
