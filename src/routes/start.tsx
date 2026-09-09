import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { CosmicBreadcrumb } from "@/components/cosmic-breadcrumb";
import { PrivacyEditor } from "@/components/twin/privacy-editor";
import { LocalOnlyNote, type AtlasRecordState } from "@/components/twin/local-only-note";
import { buildDiagnosticsReport, diagnosticsFileName } from "@/lib/atlas/diagnostics";
import { atlasBoundaryLogFn } from "@/lib/diagnostics.functions";
import {
  attachWalkPhotoFn,
  chooseWalkPathwayFn,
  identifyWalkRoomFn,
  rateGuidanceFn,
  shareWalkFn,
  startWalkFn,
} from "@/lib/demo.functions";
import { rememberPendingWalk } from "@/lib/pending-walk";
import { applyPrivacyMasks, type PrivacyMask } from "@/lib/privacy-mask";
import {
  observationKindOf,
  observationTrust,
  pathwayTierOf,
  ROOM_ROLES,
  type RenovationPathway,
  type RoomObservation,
} from "@/lib/room-intel";

export const Route = createFileRoute("/start")({
  head: () => ({
    meta: [
      { title: "See your room read in 30 seconds — Home Flow" },
      {
        name: "description",
        content:
          "Type an address, add a photo, and Home Flow reads the room: what it noticed, why, and three honest ways forward.",
      },
      { property: "og:title", content: "See your room read in 30 seconds — Home Flow" },
      {
        property: "og:description",
        content: "Address to observations to three renovation pathways, with a shareable page at the end.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StartWalk,
});

type Step = "address" | "photo" | "room" | "reading" | "pathways";

type Reading = {
  elementId: string;
  roomLabel: string;
  proposedRoomType: string;
  readFrom: string;
  observations: RoomObservation[];
  pathways: RenovationPathway[];
  atlas?: {
    element: AtlasRecordState;
    observations: AtlasRecordState;
    observationRecords?: Record<string, AtlasRecordState>;
  } | null;
  guidance: {
    domain: string;
    knowledgeVersion: string;
    freshness: "live" | "cache" | "stale_cache" | "unavailable";
    items: { id: string; principle: string; guidance: string }[];
  } | null;
};

type Scope = {
  pathway: { tierLabel: string; intent: string; scope_summary: string; indicative_effort: string };
  trades: {
    trade: string;
    supplier: string;
    lines: { id: string; materialName: string; location: string }[];
  }[];
} | null;

function StartWalk() {
  const startWalk = useServerFn(startWalkFn);
  const attachPhoto = useServerFn(attachWalkPhotoFn);
  const identifyRoom = useServerFn(identifyWalkRoomFn);
  const choosePathway = useServerFn(chooseWalkPathwayFn);
  const shareWalk = useServerFn(shareWalkFn);
  const rateGuidance = useServerFn(rateGuidanceFn);
  const fetchBoundaryLog = useServerFn(atlasBoundaryLogFn);

  const [step, setStep] = useState<Step>("address");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [address, setAddress] = useState("");
  const [walk, setWalk] = useState<{ guestToken: string; propertyId: string; formattedAddress: string } | null>(null);
  const [heroUrl, setHeroUrl] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const [roomLabel, setRoomLabel] = useState<string>("Kitchen");
  const [roomRole, setRoomRole] = useState("");
  const [reading, setReading] = useState<Reading | null>(null);
  const [chosenTier, setChosenTier] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [verdicts, setVerdicts] = useState<Record<string, string>>({});

  const guard = async (label: string, run: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await run();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  };

  const submitAddress = () =>
    guard("address", async () => {
      const result = await startWalk({ data: { address } });
      setWalk({
        guestToken: result.guestToken,
        propertyId: result.propertyId,
        formattedAddress: result.formattedAddress,
      });
      setHeroUrl(result.heroUrl);
      // Held only in this browser, so signing in later keeps this property.
      rememberPendingWalk({ guestToken: result.guestToken, propertyId: result.propertyId });
      setStep("photo");
    });

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPending(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const confirmPhoto = (masks: PrivacyMask[]) =>
    guard("photo", async () => {
      if (!pending || !walk) return;
      const flattened = await applyPrivacyMasks(pending, masks);
      const uploaded = await attachPhoto({
        data: {
          guestToken: walk.guestToken,
          propertyId: walk.propertyId,
          dataUrl: flattened.dataUrl,
          mediaType: flattened.mediaType,
          privacy: flattened.privacy,
        },
      });
      setHeroUrl((uploaded as { url?: string | null }).url ?? flattened.dataUrl);
      setPending(null);
      setStep("room");
    });

  const submitRoom = () =>
    guard("room", async () => {
      if (!walk) return;
      const result = await identifyRoom({
        data: {
          guestToken: walk.guestToken,
          propertyId: walk.propertyId,
          roomLabel,
          roomRole: roomRole.trim() || null,
        },
      });
      setReading(result as unknown as Reading);
      setStep("reading");
    });

  const pick = (pathwayId: string, tier: string) =>
    guard("pathway", async () => {
      if (!walk) return;
      setChosenTier(tier);
      const result = await choosePathway({
        data: { guestToken: walk.guestToken, propertyId: walk.propertyId, pathwayId, render: true },
      });
      const render = result.render as { url?: string | null } | null;
      if (render?.url) setHeroUrl(render.url);
      setScope(result.scope as unknown as Scope);
    });

  const createLink = () =>
    guard("share", async () => {
      if (!walk) return;
      const result = await shareWalk({ data: { guestToken: walk.guestToken, propertyId: walk.propertyId } });
      setShareToken(result.token);
    });

  const rate = (guidanceId: string, verdict: "helped" | "not_relevant" | "wrong") =>
    guard("guidance", async () => {
      if (!walk || !reading?.guidance) return;
      setVerdicts((current) => ({ ...current, [guidanceId]: verdict }));
      await rateGuidance({
        data: {
          guestToken: walk.guestToken,
          propertyId: walk.propertyId,
          twinElementId: reading.elementId,
          domain: reading.guidance.domain,
          guidanceId,
          knowledgeVersion: reading.guidance.knowledgeVersion,
          verdict,
        },
      });
    });

  /**
   * A developer-readable JSON file: which records stayed local, the exact
   * reason for each, and any forbidden-field filter hits. Nothing is sent.
   */
  const exportDiagnostics = () =>
    guard("diagnostics", async () => {
      if (!reading) return;
      const boundary = (await fetchBoundaryLog()) as Awaited<ReturnType<typeof fetchBoundaryLog>>;
      const records = [
        {
          recordId: reading.elementId,
          recordType: "twin_element",
          label: reading.roomLabel,
          state: reading.atlas?.element ?? { status: "unknown", reason: null },
        },
        ...reading.observations.map((observation) => ({
          recordId: observation.id,
          recordType: "room_observation",
          label: observation.statement,
          state:
            reading.atlas?.observationRecords?.[observation.id] ??
            reading.atlas?.observations ?? { status: "unknown", reason: null },
        })),
      ];
      const report = buildDiagnosticsReport({
        records,
        log: boundary.log,
        atlasSyncEnabled: boundary.atlasSyncEnabled,
      });
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = diagnosticsFileName();
      anchor.click();
      URL.revokeObjectURL(url);
    });

  const stepIndex = ["address", "photo", "room", "reading", "pathways"].indexOf(step);

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10">
      <CosmicBreadcrumb
        className="mb-8"
        trail={{
          property: walk ? walk.formattedAddress.split(",")[0] : null,
          room: reading ? `Room — ${reading.roomLabel}` : null,
          observation: reading?.observations[0] ? `Observation — ${reading.observations[0].statement}` : null,
          recommendation: chosenTier ? `Recommendation — ${pathwayTierOf(chosenTier).label}` : null,
        }}
      />

      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Let’s read your room together
        </h1>
        <p className="mt-3 text-muted-foreground">
          Type the address, add a photo if you have one, and Home Flow will tell you what it noticed,
          what it is basing that on, and three honest ways forward.
        </p>
      </header>

      <ol className="mt-8 flex flex-wrap gap-2 text-xs">
        {["Address", "Photo", "Room", "What we noticed", "Ways forward"].map((label, index) => (
          <li
            key={label}
            className={`rounded-full border px-3 py-1 ${
              index === stepIndex
                ? "border-primary bg-primary/10 text-foreground"
                : index < stepIndex
                  ? "border-border text-muted-foreground"
                  : "border-border/50 text-muted-foreground/60"
            }`}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {error && (
        <p className="mt-6 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">{error}</p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <section className="space-y-6">
          {step === "address" && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void submitAddress();
              }}
            >
              <label htmlFor="address" className="text-sm font-medium">
                Property address
              </label>
              <input
                id="address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="12 Example Street, Suburb"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy !== null || address.trim().length < 6}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
              >
                {busy === "address" ? "Finding the property…" : "Start the walkthrough"}
              </button>
              <p className="text-xs text-muted-foreground">
                No account needed. If you sign in later, this walkthrough comes with you.
              </p>
            </form>
          )}

          {step === "photo" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-medium">Add a photo of the room</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Optional. The street view already carries the walkthrough — a photo of the actual room
                  just makes the reading far more specific. Anything identifiable can be hidden before
                  it leaves your device.
                </p>
              </div>
              {pending ? (
                <PrivacyEditor
                  dataUrl={pending}
                  busy={busy === "photo"}
                  onCancel={() => setPending(null)}
                  onConfirm={(masks) => void confirmPhoto(masks)}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(event) => onFile(event.target.files?.[0])}
                    className="text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setStep("room")}
                    className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground hover:border-primary/60"
                  >
                    Skip for now
                  </button>
                </div>
              )}
            </div>
          )}

          {step === "room" && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submitRoom();
              }}
            >
              <div>
                <h2 className="text-lg font-medium">Which room is this?</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  You name it, not the software. If Home Flow guesses differently, your answer wins.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {ROOM_ROLES.map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setRoomLabel(role)}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      roomLabel === role ? "border-primary bg-primary/10" : "border-border text-muted-foreground"
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                <label htmlFor="role" className="text-sm font-medium">
                  What does this room have to do? (optional)
                </label>
                <textarea
                  id="role"
                  value={roomRole}
                  onChange={(event) => setRoomRole(event.target.value)}
                  rows={3}
                  placeholder="Cooking for five, homework at the bench, and it’s where everyone lands after school."
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy !== null}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
              >
                {busy === "room" ? "Reading the room…" : "Read this room"}
              </button>
            </form>
          )}

          {step === "reading" && reading && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-medium">What we noticed</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Read from your {reading.readFrom.replace("_", " ")}. Nothing here is stated as fact —
                  each line carries the basis it came from, and how confident it is.
                </p>
              </div>
              <ul className="space-y-3">
                {reading.observations.map((observation) => (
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
                      <LocalOnlyNote
                        state={
                          reading.atlas?.observationRecords?.[observation.id] ??
                          reading.atlas?.observations
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => void exportDiagnostics()}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:border-primary/60"
              >
                Export diagnostics (JSON)
              </button>

              {reading.guidance && reading.guidance.items.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <h3 className="text-sm font-medium">Spatial guidance</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Held in the wider knowledge base, not read off your photo
                    {reading.guidance.freshness === "stale_cache" ? " (last known copy)" : ""}.
                  </p>
                  <ul className="mt-3 space-y-3">
                    {reading.guidance.items.map((item) => (
                      <li key={item.id} className="text-xs">
                        <p className="font-medium">{item.principle}</p>
                        <p className="mt-0.5 text-muted-foreground">{item.guidance}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {verdicts[item.id] ? (
                            <span className="text-[11px] text-muted-foreground">Thanks — noted.</span>
                          ) : (
                            (
                              [
                                ["helped", "This helped"],
                                ["not_relevant", "Not relevant"],
                                ["wrong", "This is wrong"],
                              ] as const
                            ).map(([verdict, label]) => (
                              <button
                                key={verdict}
                                type="button"
                                disabled={busy !== null}
                                onClick={() => void rate(item.id, verdict)}
                                className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:border-primary/60 disabled:opacity-60"
                              >
                                {label}
                              </button>
                            ))
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={() => setStep("pathways")}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                Show me the ways forward
              </button>
            </div>
          )}

          {step === "pathways" && reading && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-medium">Three ways forward</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Same room, three levels of commitment. Pick one and Home Flow draws it and lists what
                  it involves.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {reading.pathways.map((pathway) => {
                  const tier = pathwayTierOf(pathway.pathway_tier);
                  const active = chosenTier === pathway.pathway_tier;
                  return (
                    <button
                      key={pathway.id}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void pick(pathway.id, pathway.pathway_tier)}
                      className={`rounded-lg border p-3 text-left transition ${
                        active ? "border-primary bg-primary/5" : "border-border hover:border-primary/60"
                      } disabled:opacity-70`}
                    >
                      <div className="text-sm font-medium">{tier.label}</div>
                      <p className="mt-1 text-xs text-muted-foreground">{tier.summary}</p>
                      <p className="mt-2 text-xs">{pathway.intent}</p>
                      <p className="mt-2 text-[11px] text-muted-foreground">{pathway.indicative_effort}</p>
                    </button>
                  );
                })}
              </div>

              {busy === "pathway" && (
                <p className="text-sm text-muted-foreground">
                  Drawing the {chosenTier ? pathwayTierOf(chosenTier).label.toLowerCase() : "chosen"} option…
                </p>
              )}

              {scope && (
                <div className="rounded-lg border border-border bg-card p-4">
                  <h3 className="text-sm font-medium">Preliminary builder scope — {scope.pathway.tierLabel}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{scope.pathway.scope_summary}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{scope.pathway.indicative_effort}</p>
                  {scope.trades.length > 0 && (
                    <dl className="mt-3 space-y-2">
                      {scope.trades.map((trade) => (
                        <div key={`${trade.trade}-${trade.supplier}`} className="text-xs">
                          <dt className="font-medium">
                            {trade.trade} — {trade.supplier}
                          </dt>
                          <dd className="text-muted-foreground">
                            {trade.lines
                              .map((line) => `${line.materialName} (${line.location})`)
                              .join(", ")}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void createLink()}
                      disabled={busy !== null}
                      className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-60"
                    >
                      {shareToken ? "Link ready" : busy === "share" ? "Creating link…" : "Create a shareable page"}
                    </button>
                    <Link to="/login" className="text-xs underline">
                      Sign in to keep this property
                    </Link>
                  </div>
                  {shareToken && (
                    <p className="mt-3 break-all text-xs">
                      <Link to="/shared/$token" params={{ token: shareToken }} className="underline">
                        Open the shared page
                      </Link>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="space-y-3">
          <div className="overflow-hidden rounded-lg border border-border bg-muted">
            {heroUrl ? (
              <img
                src={heroUrl}
                alt={walk ? `The property at ${walk.formattedAddress}` : "The property"}
                className="block aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center text-xs text-muted-foreground">
                Your property appears here
              </div>
            )}
          </div>
          {walk && <p className="text-xs text-muted-foreground">{walk.formattedAddress}</p>}
        </aside>
      </div>
    </main>
  );
}
