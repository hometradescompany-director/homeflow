# Vendored contract — atlas-event/v1

Verbatim copy of Atlas's pure event-ingest boundary logic.

| | |
| --- | --- |
| Atlas project | Atlas Project (`d387b620-9214-499c-9e87-1890a12131ad`) |
| Source path | `src/modules/gateway/lib/event-ingest.ts` |
| Source commit | `6ba008eca5f286cbb388865a5095cd27a39d1afe` |
| Snapshot read | `db3db89f` (the read-only snapshot available to this workspace) |
| Copy date | 2026-08-28 |
| Copied | verbatim, byte for byte. Only the file's location differs; the module is dependency-free, so no import needed changing. |

## Recorded digest

    sha256(index.ts) = 9c0ac3450f608397e4d71f033fe216a1987cde93615e7506ace103cc8812d4e1

Re-hashed by `src/__tests__/atlas-vendored-contracts.test.ts`.

## The shape this replaced

Home Flow previously sent a hand-authored *batch* envelope
(`{contract, origin, events: [...]}`) with `idempotency_key`, `event_name`,
`subject_entity_type`, `parent_ref`, `confidence` and `sequence` on the wire.
Current Atlas accepts one event per POST as
`{contract, event_id, name, occurred_at, subject_ref, atlas_entity_id, source_sequence, payload}`.
The drift is closed by the adapter in `src/lib/atlas/adapters.ts`, not by
widening this file.
