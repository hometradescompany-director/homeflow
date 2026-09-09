import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { IsoCanvas, type SurfaceTint } from "@/components/twin/iso-canvas";
import { AnchorPicker } from "@/components/twin/anchor-picker";
import { PrivacyEditor } from "@/components/twin/privacy-editor";
import { HeroSet, type HeroFrames } from "@/components/twin/hero-set";
import { MaterialPanel, type Application, type MaterialIdentity } from "@/components/twin/material-panel";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { confidenceLabel } from "@/lib/heartbeat4";

/** When the frame was taken, falling back to when we recorded it. */
function stampOf(item: { captured_at?: string | null; created_at?: string | null }) {
  const raw = item.captured_at ?? item.created_at;
  if (!raw) return "time unknown";
  return new Date(raw).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
import {
  addElementFn,
  applyMaterialFn,
  applyThemeFn,
  clearApplicationFn,
  getTwinFn,
  listMaterialsFn,
  materialScheduleFn,
  removeElementFn,
  renderTwinFn,
  selectHeroRenderFn,
  rateRenderFn,
  setPhotoAnchorFn,
  updateElementFn,
  uploadClientPhotoFn,
} from "@/lib/homeflow.functions";
import { HERO_VIEWS, heroViewOf, readHeroMeta, type HeroViewId } from "@/lib/hero-views";
import { focusOf, readAnchor, type AnchorFocusId, type AnchorRegion } from "@/lib/photo-anchor";
import { applyPrivacyMasks, type PrivacyMask } from "@/lib/privacy-mask";
import { shade, tintFromColour } from "@/lib/material-tint";
import {
  THEME_PRESETS,
  UNIT_METRES,
  areaSqm,
  blockOf,
  type BlockGeometry,
  type SurfaceKey,
  type TwinElement,
} from "@/lib/twin-model";

export const Route = createFileRoute("/_authenticated/home/$propertyId")({
  head: () => ({
    meta: [
      { title: "Home twin studio — Hometradesco" },
      {
        name: "description",
        content:
          "Move rooms, choose real materials by manufacturer and SKU, and render your home from its own live model.",
      },
      { property: "og:title", content: "Home twin studio — Hometradesco" },
      {
        property: "og:description",
        content: "Edit your home like a model, and take the material schedule to a vendor.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="font-serif text-3xl">We couldn’t open that home</h1>
      <p className="mt-3 text-sm text-muted-foreground">{error.message}</p>
      <Link to="/home" className="mt-6 inline-block text-sm underline">
        Back to your homes
      </Link>
    </div>
  ),
  notFoundComponent: () => (
    <div className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="font-serif text-3xl">That home isn’t here</h1>
      <Link to="/home" className="mt-6 inline-block text-sm underline">
        Back to your homes
      </Link>
    </div>
  ),
  component: TwinStudio,
});

type Tab = "materials" | "rooms" | "evidence" | "schedule" | "timeline";

function TwinStudio() {
  const { propertyId } = Route.useParams();
  const queryClient = useQueryClient();

  const getTwin = useServerFn(getTwinFn);
  const listMaterials = useServerFn(listMaterialsFn);
  const getSchedule = useServerFn(materialScheduleFn);
  const updateElement = useServerFn(updateElementFn);
  const addElement = useServerFn(addElementFn);
  const removeElement = useServerFn(removeElementFn);
  const applyMaterial = useServerFn(applyMaterialFn);
  const clearApplication = useServerFn(clearApplicationFn);
  const applyTheme = useServerFn(applyThemeFn);
  const renderTwin = useServerFn(renderTwinFn);
  const selectHero = useServerFn(selectHeroRenderFn);
  const uploadPhoto = useServerFn(uploadClientPhotoFn);
  const setPhotoAnchor = useServerFn(setPhotoAnchorFn);
  const rateRender = useServerFn(rateRenderFn);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("materials");
  const [frames, setFrames] = useState<HeroFrames>({});
  const [generating, setGenerating] = useState(false);
  const [pickedHeroId, setPickedHeroId] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  const twin = useQuery({
    queryKey: ["twin", propertyId],
    queryFn: () => getTwin({ data: { propertyId } }),
  });
  const materials = useQuery({ queryKey: ["materials"], queryFn: () => listMaterials() });
  const schedule = useQuery({
    queryKey: ["schedule", propertyId],
    queryFn: () => getSchedule({ data: { propertyId } }),
    enabled: tab === "schedule",
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["twin", propertyId] });
    await queryClient.invalidateQueries({ queryKey: ["schedule", propertyId] });
  };
  const onError = (error: Error) => toast.error("That didn’t stick", { description: error.message });

  const move = useMutation({
    mutationFn: (input: { elementId: string; geometry: BlockGeometry; intent: "move" | "resize" }) =>
      updateElement({ data: input }),
    onSuccess: refresh,
    onError,
  });
  const add = useMutation({
    mutationFn: (input: { kind: "room" | "outdoor_zone"; label: string }) =>
      addElement({
        data: {
          propertyId,
          kind: input.kind,
          label: input.label,
          geometry: { x: 0, y: -4, w: 5, h: 5, height: input.kind === "room" ? 5 : 0 },
        },
      }),
    onSuccess: async () => {
      await refresh();
      toast.success("Added to the home");
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (elementId: string) => removeElement({ data: { elementId } }),
    onSuccess: async () => {
      setSelectedId(null);
      await refresh();
    },
    onError,
  });
  const pick = useMutation({
    mutationFn: (input: { surface: SurfaceKey; materialId: string; elementId: string }) =>
      applyMaterial({
        data: {
          propertyId,
          elementId: input.elementId,
          surface: input.surface,
          materialId: input.materialId,
        },
      }),
    onSuccess: refresh,
    onError,
  });
  const clear = useMutation({
    mutationFn: (applicationId: string) => clearApplication({ data: { applicationId } }),
    onSuccess: refresh,
    onError,
  });
  const theme = useMutation({
    mutationFn: (themeId: string) => applyTheme({ data: { propertyId, themeId } }),
    onSuccess: async (result) => {
      await refresh();
      toast.success(`${result.theme} applied`, { description: `${result.applied} surfaces set` });
    },
    onError,
  });
  /** Views render one after another so each frame can land in the grid as it finishes. */
  const generateHeroSet = async () => {
    if (generating) return;
    setGenerating(true);
    setFrames(
      Object.fromEntries(HERO_VIEWS.map((view) => [view.id, { status: "pending" as const }])) as HeroFrames,
    );
    let anchorNote: string | null = null;
    for (const view of HERO_VIEWS) {
      try {
        const result = await renderTwin({ data: { propertyId, view: view.id } });
        anchorNote = result.anchor;
        setFrames((current) => ({
          ...current,
          [view.id]: { status: "ready", url: result.url, evidenceId: result.evidenceId },
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "That view didn’t come back.";
        setFrames((current) => ({ ...current, [view.id]: { status: "failed", error: message } }));
        toast.error(`${view.label} view failed`, { description: message });
      }
    }
    setGenerating(false);
    await queryClient.invalidateQueries({ queryKey: ["twin", propertyId] });
    toast.success("Hero previews ready", {
      description:
        anchorNote === "client_upload"
          ? "Anchored to your uploaded photo — pick your favourite."
          : anchorNote === "street_view"
            ? "Anchored to the street view frame — pick your favourite."
            : "Rendered from the model alone — pick your favourite.",
    });
  };

  const pickHero = useMutation({
    mutationFn: (evidenceId: string) => selectHero({ data: { evidenceId } }),
    onSuccess: async (result) => {
      setPickedHeroId(result.id);
      await queryClient.invalidateQueries({ queryKey: ["twin", propertyId] });
      toast.success("Hero set", { description: `${result.label} is now this home’s hero view.` });
    },
    onError: (error: Error) => toast.error("Could not set that hero", { description: error.message }),
  });
  const upload = useMutation({
    mutationFn: async (masks: PrivacyMask[]) => {
      if (!pending) throw new Error("Choose a photo first");
      const cleaned = await applyPrivacyMasks(pending, masks);
      return uploadPhoto({
        data: {
          propertyId,
          dataUrl: cleaned.dataUrl,
          mediaType: cleaned.mediaType,
          notes: photoNote.trim() ? photoNote.trim() : null,
          twinElementId: selectedId,
          privacy: cleaned.privacy,
        },
      });
    },
    onSuccess: async (_result, masks) => {
      setPhotoNote("");
      setPending(null);
      await refresh();
      toast.success("Photo added", {
        description: masks.length
          ? `${masks.length} area${masks.length === 1 ? "" : "s"} hidden before upload — renders only ever see the masked frame.`
          : "Your next render will be anchored to it.",
      });
    },
    onError: (error: Error) => toast.error("Upload failed", { description: error.message }),
  });
  /** Hold the chosen photo in the browser until the owner has masked it. */
  const choosePhoto = (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Upload failed", { description: "Choose an image file" });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Upload failed", { description: "Photos need to be under 10MB" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPending(String(reader.result));
      setTab("evidence");
    };
    reader.onerror = () => toast.error("Upload failed", { description: "Could not read that file" });
    reader.readAsDataURL(file);
  };
  const anchorPick = useMutation({
    mutationFn: (input: { evidenceId: string; focus: AnchorFocusId; region: AnchorRegion | null }) =>
      setPhotoAnchor({ data: input }),
    onSuccess: async (result) => {
      await refresh();
      toast.success("Anchor set", { description: `Renders will hold the ${result.label.toLowerCase()}.` });
    },
    onError: (error: Error) => toast.error("Could not set the anchor", { description: error.message }),
  });
  const rate = useMutation({
    mutationFn: (input: { evidenceId: string; verdict: "accurate" | "needs_correction" }) =>
      rateRender({ data: input }),
    onSuccess: async (result) => {
      await refresh();
      toast.success("Thanks — noted", {
        description:
          result.verdict === "accurate"
            ? "Future renders will keep reading your home this way."
            : "Future renders will hold your photo's geometry more strictly.",
      });
    },
    onError: (error: Error) => toast.error("Could not save that feedback", { description: error.message }),
  });

  const elements = (twin.data?.elements ?? []) as unknown as TwinElement[];
  const applications = (twin.data?.applications ?? []) as unknown as Application[];
  const selected = elements.find((el) => el.id === selectedId) ?? null;

  const tints = useMemo<SurfaceTint>(() => {
    const result: SurfaceTint = {};
    for (const app of applications) {
      if (!app.twin_element_id || !app.material) continue;
      const hex = tintFromColour(app.material.colour);
      if (!hex) continue;
      const current = result[app.twin_element_id] ?? {};
      if (app.surface === "floor" || app.surface === "roof" || app.surface === "ground") {
        current.top = hex;
      } else if (app.surface === "cladding" || app.surface === "walls") {
        current.side = hex;
      }
      result[app.twin_element_id] = current;
    }
    for (const key of Object.keys(result)) {
      const entry = result[key]!;
      if (entry.top && !entry.side) entry.side = shade(entry.top);
      if (entry.side && !entry.top) entry.top = shade(entry.side, 0.14);
    }
    return result;
  }, [applications]);

  const busy = move.isPending || pick.isPending || clear.isPending || theme.isPending || add.isPending;
  const evidence = twin.data?.evidence ?? [];
  const evidenceById = useMemo(
    () => new Map(evidence.map((item) => [item.id as string, item])),
    [evidence],
  );
  const renders = evidence.filter((item) => item.source === "ai_render");
  const storedHero = renders.find((item) => readHeroMeta((item as { metadata?: unknown }).metadata).selected) ?? null;
  const selectedHeroId = pickedHeroId ?? (storedHero ? (storedHero.id as string) : null);

  /** Stored renders fill the grid on load; this session's frames win where they exist. */
  const heroFrames = useMemo<HeroFrames>(() => {
    const base: HeroFrames = {};
    for (const item of [...renders].reverse()) {
      const meta = readHeroMeta((item as { metadata?: unknown }).metadata);
      if (!meta.view) continue;
      base[meta.view] = { status: "ready", url: item.url, evidenceId: item.id as string };
    }
    return { ...base, ...frames };
  }, [renders, frames]);

  const selectedHeroFrame =
    HERO_VIEWS.map((view) => heroFrames[view.id]).find((frame) => frame?.evidenceId === selectedHeroId) ?? null;
  const selectedHeroView =
    HERO_VIEWS.find((view) => heroFrames[view.id]?.evidenceId === selectedHeroId)?.id ?? null;
  const latestRender =
    selectedHeroFrame?.url ??
    HERO_VIEWS.map((view) => heroFrames[view.id]).find((frame) => frame?.url)?.url ??
    null;
  const clientPhoto = evidence.find((item) => item.source === "client_upload") ?? null;
  const activeAnchor = readAnchor((clientPhoto as { metadata?: unknown } | null)?.metadata);
  const anchorLabel = clientPhoto
    ? "your photo"
    : evidence.some((item) => item.source === "street_view")
      ? "street view"
      : "the model only";

  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-7xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link to="/home" className="text-xs uppercase tracking-wide text-muted-foreground hover:text-foreground">
              ← Your homes
            </Link>
            <h1 className="mt-2 font-serif text-3xl md:text-4xl tracking-tight">
              {twin.data?.property?.display_name ?? "Home twin"}
            </h1>
            <p className="text-sm text-muted-foreground">{twin.data?.property?.formatted_address}</p>
          </div>
          <div className="flex items-center gap-3">
            <select
              aria-label="Apply a theme"
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) theme.mutate(event.target.value);
                event.currentTarget.value = "";
              }}
              className="rounded-md border border-border bg-card px-3 py-2 text-sm"
            >
              <option value="">Apply a theme…</option>
              {THEME_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void generateHeroSet()}
              disabled={generating}
              className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {generating ? "Rendering…" : "Generate hero previews"}
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
            {clientPhoto?.url ? (
              <img
                src={clientPhoto.url}
                alt="Your uploaded photo of this home"
                className="h-14 w-20 rounded-md object-cover"
              />
            ) : (
              <div className="flex h-14 w-20 items-center justify-center rounded-md border border-dashed border-border text-[10px] text-muted-foreground">
                No photo
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                Renders are anchored to <span className="font-medium">{anchorLabel}</span>.
                {clientPhoto && activeAnchor ? (
                  <span className="text-muted-foreground">
                    {" "}
                    Holding the {focusOf(activeAnchor.focus).label.toLowerCase()}
                    {activeAnchor.region ? " in the marked region" : ""}.
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {clientPhoto
                  ? "Open Evidence to mark which part of the photo the render must hold."
                  : "Add your own photos so the concept keeps your real geometry and light."}
              </p>
            </div>
            <label className="cursor-pointer rounded-md border border-border px-3 py-2 text-xs hover:border-primary/60">
              {upload.isPending ? "Uploading…" : "Upload a photo"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={upload.isPending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = "";
                  if (file) choosePhoto(file);
                }}
              />
            </label>
          </div>
        </div>

        <div className="mt-4">
          <HeroSet
            frames={heroFrames}
            selectedEvidenceId={selectedHeroId}
            generating={generating}
            picking={pickHero.isPending}
            onGenerate={() => void generateHeroSet()}
            onPick={(evidenceId) => pickHero.mutate(evidenceId)}
          />
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="h-[520px]">
              {twin.isLoading ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  Building your model…
                </div>
              ) : (
                <IsoCanvas
                  elements={elements}
                  tints={tints}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onCommit={(elementId, geometry, intent) => move.mutate({ elementId, geometry, intent })}
                  disabled={busy}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <span>Drag a space to move it. Select it, then drag the handle to resize. 1 step = {UNIT_METRES} m.</span>
              <span>
                {selected
                  ? `${selected.label ?? selected.kind} · ${areaSqm(selected)} m² · ${confidenceLabel(
                      selected.confidence,
                    )}`
                  : `${elements.length} elements`}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card">
            <div className="flex gap-1 border-b border-border px-3 pt-3 text-xs">
              {(["materials", "rooms", "evidence", "schedule", "timeline"] as Tab[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value)}
                  className={`rounded-t-md px-3 py-2 capitalize transition-colors ${
                    tab === value ? "bg-muted font-medium text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>

            <div className="max-h-[520px] overflow-y-auto p-5">
              {tab === "materials" && (
                <MaterialPanel
                  element={selected}
                  materials={(materials.data ?? []) as unknown as MaterialIdentity[]}
                  applications={applications}
                  busy={busy}
                  onApply={(surface, materialId) =>
                    selected && pick.mutate({ surface, materialId, elementId: selected.id })
                  }
                  onClear={(applicationId) => clear.mutate(applicationId)}
                />
              )}

              {tab === "rooms" && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => add.mutate({ kind: "room", label: "New room" })}
                      className="rounded-md border border-border px-3 py-2 text-xs hover:border-primary/60"
                    >
                      Add room
                    </button>
                    <button
                      type="button"
                      onClick={() => add.mutate({ kind: "outdoor_zone", label: "New outdoor zone" })}
                      className="rounded-md border border-border px-3 py-2 text-xs hover:border-primary/60"
                    >
                      Add outdoor zone
                    </button>
                  </div>
                  <ul className="divide-y divide-border text-sm">
                    {elements.map((element) => {
                      const block = blockOf(element);
                      return (
                        <li key={element.id} className="flex items-center justify-between gap-3 py-2">
                          <button
                            type="button"
                            onClick={() => setSelectedId(element.id)}
                            className={`text-left ${selectedId === element.id ? "font-medium" : ""}`}
                          >
                            {element.label ?? element.kind}
                            <span className="block text-xs text-muted-foreground">
                              {element.kind.replace("_", " ")} · {(block.w * UNIT_METRES).toFixed(1)} ×{" "}
                              {(block.h * UNIT_METRES).toFixed(1)} m
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => remove.mutate(element.id)}
                            className="text-xs text-muted-foreground underline hover:text-foreground"
                          >
                            Remove
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {tab === "evidence" && (
                <div className="space-y-4">
                  <div className="rounded-md border border-border p-3">
                    <label htmlFor="photo-note" className="text-xs font-medium">
                      Add a photo of this home
                    </label>
                    <input
                      id="photo-note"
                      value={photoNote}
                      onChange={(event) => setPhotoNote(event.target.value)}
                      placeholder={
                        selected ? `What are we looking at in ${selected.label ?? selected.kind}?` : "What are we looking at?"
                      }
                      maxLength={280}
                      className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    />
                    <label className="mt-2 inline-block cursor-pointer rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90">
                      {upload.isPending ? "Uploading…" : "Choose photo"}
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={upload.isPending}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (file) choosePhoto(file);
                        }}
                      />
                    </label>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {selected
                        ? `Linked to ${selected.label ?? selected.kind}.`
                        : "Select a space first to link the photo to it."}
                      {" "}You’ll get a privacy check before anything is uploaded.
                    </p>
                  </div>
                  {pending && (
                    <PrivacyEditor
                      dataUrl={pending}
                      busy={upload.isPending}
                      onCancel={() => setPending(null)}
                      onConfirm={(masks) => upload.mutate(masks)}
                    />
                  )}
                  {latestRender && (
                    <figure>
                      <img src={latestRender} alt="Hero preview of the current twin" className="rounded-md" />
                      <figcaption className="mt-1 text-xs text-muted-foreground">
                        {selectedHeroView
                          ? `${heroViewOf(selectedHeroView).label} view — your chosen hero.`
                          : "Rendered from the current model and material selections."}
                      </figcaption>
                    </figure>
                  )}
                  {evidence.map((item) => {
                    const anchorable = item.source === "client_upload" || item.source === "street_view";
                    const itemAnchor = readAnchor((item as { metadata?: unknown }).metadata);
                    const meta = ((item as { metadata?: unknown }).metadata ?? {}) as Record<string, unknown>;
                    const anchorId = typeof meta["anchor_evidence_id"] === "string" ? (meta["anchor_evidence_id"] as string) : null;
                    const anchorItem = anchorId ? evidenceById.get(anchorId) : null;
                    const verdict = meta["render_feedback"] === "accurate"
                      ? "accurate"
                      : meta["render_feedback"] === "needs_correction"
                        ? "needs_correction"
                        : null;
                    const privacy = (meta["privacy"] ?? null) as { masks?: number; modes?: string[] } | null;
                    return (
                      <figure key={item.id}>
                        {item.url ? (
                          anchorable ? (
                            <AnchorPicker
                              url={item.url}
                              anchor={itemAnchor}
                              busy={anchorPick.isPending}
                              onSave={({ focus, region }) =>
                                anchorPick.mutate({ evidenceId: item.id as string, focus, region })
                              }
                            />
                          ) : (
                            <img
                              src={item.url}
                              alt={`${String(item.source).replace("_", " ")} of the property`}
                              className="rounded-md"
                              loading="lazy"
                            />
                          )
                        ) : (
                          <div className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground">
                            Image unavailable
                          </div>
                        )}
                        <figcaption className="mt-1 text-xs text-muted-foreground">
                          {String(item.source).replace("_", " ")} · {stampOf(item)} · {confidenceLabel(item.confidence ?? 0)}
                          {itemAnchor ? ` · anchor: ${focusOf(itemAnchor.focus).label.toLowerCase()}` : ""}
                          {privacy?.masks
                            ? ` · privacy: ${privacy.masks} area${privacy.masks === 1 ? "" : "s"} hidden (${(privacy.modes ?? ["blur"]).join(", ")})`
                            : ""}
                          {item.notes ? ` · ${item.notes}` : ""}
                        </figcaption>
                        {item.source === "ai_render" && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {(
                              [
                                { id: "accurate", label: "Looks like my photo" },
                                { id: "needs_correction", label: "Needs correction" },
                              ] as const
                            ).map((option) => (
                              <button
                                key={option.id}
                                type="button"
                                disabled={rate.isPending}
                                onClick={() =>
                                  rate.mutate({ evidenceId: item.id as string, verdict: option.id })
                                }
                                className={`rounded-md border px-2 py-1 text-[11px] font-medium disabled:opacity-50 ${
                                  verdict === option.id
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border text-foreground hover:bg-muted"
                                }`}
                              >
                                {option.label}
                              </button>
                            ))}
                            {verdict && (
                              <span className="text-[11px] text-muted-foreground">
                                {verdict === "accurate"
                                  ? "Kept as a good read of your home."
                                  : "Next renders will hold your photo harder."}
                              </span>
                            )}
                          </div>
                        )}
                        {item.source === "ai_render" && (
                          anchorItem ? (
                            <div className="mt-2 flex items-center gap-2 rounded-md border border-border p-2">
                              {anchorItem.url && (
                                <img
                                  src={anchorItem.url}
                                  alt="The upload this render was anchored to"
                                  className="h-10 w-10 rounded object-cover"
                                  loading="lazy"
                                />
                              )}
                              <p className="text-[11px] text-muted-foreground">
                                Grown from {String(anchorItem.source).replace("_", " ")} captured {stampOf(anchorItem)}
                                {typeof meta["anchor_focus"] === "string"
                                  ? ` · ${focusOf(meta["anchor_focus"] as AnchorFocusId).label.toLowerCase()} anchor`
                                  : ""}
                                {" · "}
                                {confidenceLabel(anchorItem.confidence ?? 0)}
                              </p>
                            </div>
                          ) : (
                            <p className="mt-2 text-[11px] text-muted-foreground">
                              No anchor photo recorded for this render.
                            </p>
                          )
                        )}
                      </figure>
                    );
                  })}
                  {!evidence.length && (
                    <p className="text-sm text-muted-foreground">No imagery captured for this address yet.</p>
                  )}
                </div>
              )}

              {tab === "schedule" && (
                <div className="space-y-6">
                  {schedule.isLoading && <p className="text-sm text-muted-foreground">Building the schedule…</p>}
                  {(schedule.data ?? []).map((group) => (
                    <section key={`${group.trade}-${group.supplier}`}>
                      <h3 className="text-sm font-medium">{group.trade}</h3>
                      <p className="text-xs text-muted-foreground">{group.supplier}</p>
                      <ul className="mt-2 space-y-2 text-xs">
                        {group.lines.map((line) => (
                          <li key={line.id} className="rounded-md border border-border p-2">
                            <p className="text-sm text-foreground">{line.materialName}</p>
                            <p className="text-muted-foreground">
                              {[line.location, line.surface, line.sku].filter(Boolean).join(" · ")}
                            </p>
                            <p className="text-muted-foreground">
                              {[line.manufacturer, line.colour, line.finish].filter(Boolean).join(" · ")}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                  {schedule.data?.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Choose some materials and they’ll gather here by trade and supplier.
                    </p>
                  )}
                </div>
              )}

              {tab === "timeline" && (
                <ol className="space-y-3 text-xs">
                  {(twin.data?.events ?? []).map((event) => (
                    <li key={event.id} className="border-l-2 border-border pl-3">
                      <p className="text-sm text-foreground">{String(event.event_name).replace(/[._]/g, " ")}</p>
                      <p className="text-muted-foreground">
                        {new Date(event.occurred_at as string).toLocaleString()}
                      </p>
                    </li>
                  ))}
                  {!twin.data?.events?.length && (
                    <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
                  )}
                </ol>
              )}
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}