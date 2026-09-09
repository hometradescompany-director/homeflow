# Home Flow V1.1 — Smallest Complete Demonstration

Goal: a builder can hand someone a phone, type an address, and 30 seconds later be
looking at a shareable page that says *this is your room, here is what we noticed,
here are three ways forward, here is roughly what it involves.*

Home Flow stays its own product and repository. It may call Atlas through the
documented Heartbeat4 envelope, but nothing in this plan merges the two.

Guiding rule applied to every task below: if it doesn't make the 30-second demo
better, it is deferred and listed at the bottom.

---

## What already works and is reused unchanged

- Event spine (`property_events` + Heartbeat4 bridge): every step becomes an event.
- Address intake: geocode plus Street View and aerial capture as evidence.
- Client photo upload with in-browser privacy masking.
- Material identities with supplier and trade data, and the schedule grouping.

## The two real gaps

1. Nothing in the database knows what a room *is* diagnostically. There are no
   observations, no recommendations, no pathways.
2. The good product sits behind login and nothing is shareable.

Everything else in this plan is consolidation, not new capability.

---

## Consolidation first (removes duplicate systems)

**One rendering pipeline.** `src/routes/api/render.ts` and
`src/lib/twin-render.server.ts` are two pipelines with two prompt builders, two
image extractors, two storage conventions and two lead stores. Keep the
event-sourced one. Extract the shared parts into `src/lib/image-gateway.server.ts`
(gateway call plus SSE image extraction), retire `render_submissions`,
`room-photos` and `concept-renders`, and repoint `/start` at the Home Flow spine
so every render lands in `property_evidence` with provenance.

**One intake funnel.** `/start` becomes the public demo walk. `/home` stays as the
signed-in library of saved properties. A guest who signs in keeps their property.

**One metadata reader.** Anchor and hero metadata is read in three places that must
agree on one JSON shape. Fold it into a single `readEvidenceMeta` in
`src/lib/photo-anchor.ts`.

---

## Data model additions

Two tables, both on the existing spine, both keyed to a room (`twin_elements`) so
nothing is duplicated:

- **`room_observations`** — one row per transparent statement about a room:
  `twin_element_id`, `property_id`, `observation_kind` (light, flow, storage,
  condition, proportion), `statement`, `basis` (what evidence led to it),
  `source_evidence_id`, plus the standard confidence and provenance columns.
  Observations are never presented as fact; each one renders with its confidence
  label and the frame it came from.
- **`renovation_pathways`** — three rows per room, `pathway_tier`
  (refresh, reconfigure, rebuild), `intent`, `scope_summary`, `indicative_effort`,
  and a link back to the observations it answers.

Builder scope is *derived*, not stored: it reads the chosen pathway plus the
existing `material_applications` through `materialSchedule`. No third store.

Events added to the Heartbeat4 registry: `room.identified`,
`room.observation_recorded`, `room.pathway_proposed`, `room.pathway_chosen`,
`property.shared`.

---

## The demo walk (one route, five steps)

`/start` runs as a guest session against a real property record.

1. **Address** — existing geocode plus Street View capture. Shown immediately, so
   the screen is never empty while anything else loads.
2. **Photo** — existing upload with the privacy mask step. Optional; Street View
   carries the demo if skipped.
3. **Room identification** — the owner names the room and its role. One AI pass
   reads the anchored photo and proposes the room type plus the observations; the
   owner can correct it, and the correction outranks the model.
4. **Transparent observations** — each observation shows its statement, its
   confidence label, and a thumbnail of the frame it came from. Nothing appears
   without a basis.
5. **Three pathways** — refresh, reconfigure, rebuild. One anchored render for the
   chosen pathway only. Selecting one produces the preliminary builder scope from
   the existing trade and supplier grouping.

One render per demo, not four. Observations and pathways come from a single
structured text call, which returns in a few seconds and fills the screen while
the image is still generating.

## Save and share

- A guest property is real from step one, so nothing needs migrating on sign-up.
- `property_shares` is not a new table: a share is a `share_token` column on
  `properties` plus a `property.shared` event.
- `/shared/$token` is a public read-only route: hero, room, observations with
  confidence, chosen pathway, scope summary. Signed URLs are minted server-side on
  each request, so nothing expires in the link.

## Minimal cosmic interface

Navigation only. No galaxy, no simulator, no ambient rendering.

```text
Atlas Horizon
  └── Home Flow World
        └── Property — 12 Example Street
              └── Room — Kitchen
                    ├── Observation — north light is doing the work
                    └── Recommendation — reconfigure the bench run
```

A single persistent breadcrumb component renders this chain, each level a real
route. Atlas Horizon is one line of type establishing that Home Flow is a world
inside something larger. It links out to Atlas through the documented interface
and is inert if Atlas is not connected. The visual weight lives in depth of field
and calm hierarchy, not in animation.

---

## Technical notes

- Observations and pathways come from one structured Lovable AI text call with a
  strict schema, validated with Zod before any row is written. Cheap and fast
  relative to the image pass; the render is fired in parallel.
- The guest session is a real Supabase property row owned by an anonymous-scoped
  identity; the share route reads through a narrow public policy scoped to a
  non-null `share_token` and projects only safe columns.
- Every new table gets grants, RLS, owner-scoped read policies and a narrow public
  read for shared rows in the same migration.
- All new writes go through the existing Heartbeat4 bridge, so the timeline stays
  the product and current state stays a projection.

## Deferred (does not improve the 30-second demo)

- Four-view hero set and hero selection.
- Isometric drag editing, add/remove/resize elements.
- Theme presets.
- Render rating feedback loop.
- Anchor focus beyond whole and facade.
- Vendor quoting, cost estimation, Atlas write-back sync.
