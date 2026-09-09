# Home Flow — Property Twin & Material Identity (v1)

An Atlas-shaped, Heartbeat4-aware property experience: address in, a Sim-style editable home out, materials as living identities, and a clean handoff path to Atlas.

## What gets built

### 1. Property intake (Maps + uploads)
- Address autocomplete, then automatic capture of Street View facade imagery and satellite/aerial context for the property.
- Client photo uploads sit alongside that imagery as a second evidence source (interiors, detail, corrections).
- Every captured image is stored as an evidence record with source, capture date, and confidence — not as a loose file.

### 2. The editable twin — Phase 1 (2.5D isometric)
- An isometric plan of the home built from simple blocks: rooms, walls, openings, roof planes, outdoor zones.
- Direct manipulation only: drag a wall, drop a window, tap a surface to change it. No CAD panels, no layers dialog, no coordinate entry.
- Every element is an identified entity with relationships (this wall belongs to this room, carries this cladding, adjoins this roof plane), so nothing is a drawing artifact.
- The twin is versioned by events (wall moved, material applied, photo attached) — the current view is a projection of that history.

### 3. Materials as identities
Materials are entities, not catalogue rows. Each carries:
- Identity: manufacturer, product family, SKU
- Physical: dimensions, colour, finish, weight, thermal/fire/acoustic, maintenance
- Relationships: compatible fixings, sealants, substrates, trims, adjacent products
- Commercial: supplier, price (when known), lead time, availability
- History: where installed, photos, performance, warranty, failures, maintenance

v1 seeds a curated internal library, but the model treats supplier APIs, manufacturer catalogues, BIM objects, spec sheets, and user-created entries as *sources feeding the same identity*. Applying a material in the twin records evidence back onto that identity — the library improves with use instead of being replaced.

### 4. Themes, vibes and the spec output
- Theme/vibe presets apply coordinated material sets across the twin in one move.
- Any twin state produces a material schedule grouped by trade and supplier — the artifact you send to vendors.

### 5. The hero moment
- On first load the property renders as a cinematic, live-feeling hero: the home, softly lit, quietly animated, with the twin readable at a glance. AI render passes skin the isometric model into photoreal previews on demand, using the captured imagery as reference.

### 6. Heartbeat4 — the Atlas bridge
A small, versioned adapter inside Home Flow. Not an Atlas kernel.
- Every important entity (property, twin element, material identity, evidence, event) carries: stable id, entity type, parent/relationship refs, source + provenance, created/modified events, projected current state, confidence, stewardship boundary, Atlas sync status.
- The bridge exposes a versioned interface with a mock/local transport in development, so it can later ride an API, event bus, replication or file exchange without touching the app.
- Home Flow owns the property experience; Atlas remains continuity authority.

## Build order
1. Fix the stylesheet load error currently breaking the preview (font import moved to the document head).
2. Heartbeat4 entity conventions + local adapter, and the schema behind it: properties, evidence, twin elements, material identities, material sources, applications, events.
3. Maps connector wiring: address autocomplete, Street View + aerial capture into evidence.
4. Isometric twin canvas: render from data, direct-manipulation editing, event-sourced saves.
5. Material library and the tap-to-apply surface flow, plus theme presets.
6. AI render pass over the twin, and the material schedule export.

## Technical notes
- Google Maps via the managed connector; server-side calls only (Street View, geocoding, aerial), browser key for autocomplete.
- Twin geometry stored as normalized entities with an append-only event log; the isometric view is derived, never the source of truth.
- Materials use an identity table plus a sources table, so a manufacturer feed and a hand-entered entry can describe the same product without duplicating it.
- Renders continue through the existing AI image pipeline, extended to take the twin state and applied materials as prompt context.
- Twin canvas is 2D isometric (SVG/canvas) — no 3D engine in v1, keeping Phase 2 volumetric reconstruction open.

## Not in v1
Volumetric reconstruction from LiDAR/council plans (Phase 2), live supplier pricing APIs, continuous Atlas reconciliation (Phase 3).
