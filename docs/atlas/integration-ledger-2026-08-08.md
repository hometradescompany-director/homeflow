# Atlas ↔ Home Flow — integration ledger, 8 Aug 2026

Status: **sender verified, bridge not live.**
`ATLAS_SYNC_ENABLED` is unset (false). No packet has been sent to Atlas.

## What existed before today

- The Home Flow walkthrough: address → photo → room → observations →
  pathways, plus the guest token flow, the share link, and the twin render.
- `heartbeat4` conventions: entity types, event names, confidence levels,
  provenance envelopes.
- The local event log (`property_events`) as the product's memory.
- 44 characterization tests covering that behaviour.

## What Atlas added (its side, taken as authority here)

- Verified receivers for `atlas-entity/v1`, `atlas-event/v1` and
  `atlas-knowledge/v1`, at `/api/public/v1/{entities,events,knowledge}`.
- De-duplication on `idempotency_key`, and a `diverged` result on conflict.

## What Home Flow added

Phase 2B (already reported):

- Vendored contracts, HMAC subject references, HTTP client with timeouts,
  idempotent entity registration, durable outbox with backoff, governed
  knowledge cache, outcome feedback, drain endpoint behind a shared secret.

Phase 2C (today, verification-driven, small):

- `src/lib/atlas/validate.server.ts` — the last gate before the network.
  Checks every `atlas-event/v1` field and walks the payload for anything
  shaped like identity: uuid, email, URL, storage path, data URL, street
  address, phone number, and latitude/longitude by value.
- `drainOutbox` now runs that gate. A row that fails is parked as `failed`
  with the reason and **never sent**. The local event is untouched.
- `registry.server.ts` — the identity write is now conditional on
  `atlas_entity_id IS NULL`, so a concurrent registration cannot overwrite a
  canonical Atlas id.
- `knowledge.server.ts` — a reply on the wrong contract or the wrong domain,
  or without a guidance array, is no longer an answer: it falls back to stale
  cache, or reports unavailable with Atlas's own reason. Nothing is reshaped
  locally.
- `contracts.ts` — knowledge guidance may now carry `tradition`,
  `evidence_type`, `provenance`, `uncertainty` and `review_state`, and a
  response may carry `unavailable[]`. Home Flow passes all of it through
  unchanged and authors none of it. No feng shui claim was populated.

## Tests protecting it

72 tests, all passing, plus build and typecheck clean.

- `atlas-contract-boundary` (5) — real request builders, `fetch` stubbed:
  endpoint, contract id, origin, headers, per-event contract stamping, the
  knowledge read carrying only domain + question, silence when unconfigured,
  and an approved feng-shui answer surviving with tradition, evidence type,
  provenance, uncertainty, review state and unavailable reasons intact.
- `atlas-privacy-fixtures` (5) — one fixture carrying address, lat/long,
  owner id, guest token, share token, email, phone, homeowner notes, storage
  path, signed URL and raw property id; every value asserted absent from the
  final request, nested cases included.
- `atlas-sender-path` (8) — local event written before the queue; pending
  state; sync off means no queue at all; queue failure still keeps the local
  event; `pending → synced` touching only delivery metadata; drain reads only
  pending rows; replay keeps the same idempotency key and subject ref; five
  deferrals then failure at the sixth attempt with the local event intact;
  an unsafe row refused rather than sent.
- `atlas-degraded` (10) — fresh cache / stale cache / no cache against an
  unavailable Atlas, `unavailable[]`, contract mismatch with and without a
  cached copy; plus no re-registration, no overwrite of an existing
  `atlas_entity_id`, `diverged` recorded as its own state, and sync-off
  requiring no identity.
- Carried forward: the original 44, unchanged in intent.

## Migrations added

Phase 2B only; none today.

- `atlas_entity_map`, `atlas_outbox`, `atlas_knowledge_cache`.
- `atlas_sync_status` gained `failed`.
- `atlas_outbox_payload_is_immutable` trigger: a queued event's id, timestamp,
  payload, name and subject cannot change after insertion — only delivery
  metadata may.
- All three tables have RLS on and no policies, deliberately: they are
  backend-only plumbing and no browser session should read them.

## Feature flags and secrets

| Name | Required for | State |
| --- | --- | --- |
| `ATLAS_SYNC_ENABLED` | remote transport at all | **false / unset** |
| `HOMEFLOW_SUBJECT_HMAC_SECRET` | masked subject refs | set (permanent) |
| `ATLAS_DRAIN_SECRET` | drain endpoint | set |
| `ATLAS_BASE_URL` | reaching Atlas | not set |
| `ATLAS_HOMEFLOW_TOKEN` | Atlas auth | not set |
| `ATLAS_CLIENT_ID` | Atlas client header | defaults to `home_flow` |

With the flag off, Home Flow behaves exactly as it did before Phase 2B: local
events, local memory, no queue, no identity requirement, no data loss.

## Known unresolved issues

1. **Parent reference type is assumed.** `toAtlasEvent` masks a parent id as
   `twin_element` regardless of what the parent actually is. For a
   property-level parent the reference is stable but typed wrongly, so Atlas
   would not match it to the property reference sent at registration. Fix
   before parent-linked events matter.
2. **`diverged` has no reconciliation path.** The state is recorded correctly
   and never auto-resolved, which is right, but there is no operator screen or
   procedure yet. Today it requires reading the table.
3. **`failed` rows are terminal by hand.** Nothing re-queues them; that is
   deliberate, but it means a bad batch needs a person.
4. **Drain has no scheduler.** By instruction. It is a manual POST.
5. **Coordinate detection is heuristic.** The validator flags non-integer
   numbers between 1 and 180 as possible coordinates. A genuine measurement in
   that range would be refused rather than leaked — the safe direction, but it
   may need a units-aware exception later.
6. **Knowledge cache is never pruned.** Row count grows with distinct
   questions.

## Explicitly frozen

- `ATLAS_SYNC_ENABLED` stays false.
- No live packet, no scheduler, no Atlas-side changes.
- No UI redesign; the walkthrough, share page and twin behaviour are untouched.
- No new architecture, no new modules beyond the validator above.
- Feng shui content itself: not authored, not seeded, not inferred.

## Exact next action

Open `docs/atlas/first-live-packet-checklist.md` and work step 0 only:
confirm the six configuration prerequisites and record the current outbox
queue depth. Do not set `ATLAS_SYNC_ENABLED` until step 0 is fully ticked.

---

# Reconciliation addendum — 28 Aug 2026

Status: **still frozen.** `ATLAS_SYNC_ENABLED` remains unset (false). No packet
has been sent. The entry above is kept unchanged as historical provenance: it
records what Home Flow believed the contracts were on 8 Aug.

## What was wrong

Home Flow's boundary shapes were hand-authored from a written description of
Atlas Phase 2A, and current Atlas had moved. The drift was not cosmetic:

| Path | Home Flow sent (8 Aug) | Current Atlas accepts |
| --- | --- | --- |
| entity | `{external_ref, entity_type, parent_ref, attributes, confidence, stewardship_boundary, observed_at}` | `{contract, external_type, external_id, atlas_entity_kind, metadata}` |
| event | a **batch** envelope `{contract, origin, events[]}` with `idempotency_key`, `sequence`, `confidence` on each | **one** event per POST: `{contract, event_id, name, occurred_at, subject_ref, atlas_entity_id, source_sequence, payload}` |
| knowledge | `{contract, origin, domain, question}` → `{guidance[], stale_after}` | `{contract, domain, query, traditions?, min_review_state?, subject_ref?, limit?}` → `{contract, domain, knowledge_version, generated_at, items[], unavailable[], notes}` |
| envelope | bare response body | gateway envelope `{ok, request_id, data?, refusal?}` |
| divergence | a `state: "diverged"` field on a 200 | an HTTP **409** refusal |

Had sync been switched on, every packet would have been refused. The freeze is
what made this a cheap correction rather than an incident.

## Atlas source of truth

Atlas commit `6ba008eca5f286cbb388865a5095cd27a39d1afe`, read from a read-only
snapshot of the Atlas project. Contracts copied verbatim, copy date 2026-08-28.

## Files added

- `src/contracts/atlas-knowledge/v1/{index.ts,SOURCE.md}` — from Atlas
  `src/contracts/atlas-knowledge/v1/index.ts`.
- `src/contracts/atlas-entity/v1/{index.ts,SOURCE.md}` — from Atlas
  `src/modules/entity-core/lib/external-map.ts`.
- `src/contracts/atlas-event/v1/{index.ts,SOURCE.md}` — from Atlas
  `src/modules/gateway/lib/event-ingest.ts`.
  All three are byte-identical to Atlas, imports included; no local edits.
- `src/lib/atlas/adapters.ts` — the one place Home Flow's vocabulary becomes
  Atlas's wire shape, and the only place that may change to absorb a contract
  change.
- `src/__tests__/atlas-vendored-contracts.test.ts` — SHA-256 of each vendored
  file, asserted against the digest recorded in its `SOURCE.md`.

## Files reconciled

- `src/lib/atlas/contracts.ts` — now re-exports the vendored contract ids and
  endpoints. The hand-authored types are gone.
- `src/lib/atlas/client.server.ts` — unwraps the gateway envelope, reads
  `refusal.reason`/`refusal.stage`, and `publishEvent` replaces `publishEvents`.
- `src/lib/atlas/outbox.server.ts` — `toAtlasEvent` builds the single-event
  envelope; `drainOutbox` POSTs one row at a time. Local-event-first, immutable
  queued bodies, backoff and the six-attempt ceiling are unchanged.
- `src/lib/atlas/registry.server.ts` — builds the registration through the
  adapter; 409 is recorded as `diverged`; the identity write is still
  conditional on `atlas_entity_id IS NULL`.
- `src/lib/atlas/knowledge.server.ts` — Atlas's `items[]` shape, cached as a
  local presentation view. Freshness is now openly Home Flow's own policy
  (6 hours), because Atlas no longer sends `stale_after`.
- `src/lib/atlas/validate.server.ts` — the PII walk now also applies Atlas's own
  envelope rules and forbidden field names before anything is sent.
- Tests updated to the authoritative shapes: `atlas-contract-boundary`,
  `atlas-knowledge`, `atlas-degraded`, `atlas-outbox`, `atlas-sender-path`,
  `atlas-privacy-fixtures`, `atlas-registry`. Home Flow-owned characterization
  tests were not weakened.

## Boundaries held

- Home Flow's local domain model is unchanged. No migration, no data change, no
  UI change. Local confidence semantics are untouched; only the *display*
  confidence on an Atlas knowledge item derives from Atlas
  `confidence.aggregate`, via Atlas's own published helper.
- Every epistemic field Atlas attaches — tradition, school, evidence type, the
  four confidence dimensions, uncertainty note, cultural context, provenance,
  review state, version, and `unavailable[]` reasons — is carried through
  unchanged. No claim is authored, inferred or seeded here. No feng shui
  content was added.
- Entity kinds are mapped deny-by-default: an unmapped Home Flow type is
  refused, never guessed into the nearest Atlas kind.
- Offline and unconfigured behaviour is unchanged: 84 tests pass, including the
  degraded set.

## Results

84 tests passing across 15 files. Typecheck clean.

## Open decisions and remaining blockers

1. **`room_observation` has no Atlas entity kind.** Observations are still sent
   as events with a masked subject ref, which works, but they cannot be
   *registered* as entities. Needs an Atlas decision, not a Home Flow guess.
2. **Home Flow semantics ride inside `payload`.** `subject_entity_type`,
   `parent_ref`, `parent_entity_type` and Home Flow's confidence live there
   because the envelope has no room for them. If Atlas wants them promoted,
   that is an Atlas contract change.
3. **Knowledge `domain` is `feng_shui` only.** The former `spatial_harmony`
   domain does not exist in current Atlas.
4. **Freshness horizon is Home Flow's invention** (6 hours). Reasonable, but
   Atlas may later want to state it.
5. Carried forward, unchanged: no reconciliation screen for `diverged`,
   `failed` rows are terminal by hand, no drain scheduler, coordinate detection
   is heuristic, knowledge cache is never pruned.
6. Resolved while writing this: the `atlas_knowledge_cache` upsert conflict
   target `(domain, query_key, contract_version, knowledge_version)` matches the
   table's existing `UNIQUE` constraint, so no migration is needed.

## Exact next action

Unchanged: `docs/atlas/first-live-packet-checklist.md`, step 0 only. Its
per-request examples now need re-reading against the single-event contract
before step 1.
