# Vendored contract — atlas-entity/v1

Verbatim copy of Atlas's pure external-entity boundary logic. Home Flow reads
it; Home Flow never authors it.

| | |
| --- | --- |
| Atlas project | Atlas Project (`d387b620-9214-499c-9e87-1890a12131ad`) |
| Source path | `src/modules/entity-core/lib/external-map.ts` |
| Source commit | `6ba008eca5f286cbb388865a5095cd27a39d1afe` |
| Snapshot read | `db3db89f` (the read-only snapshot available to this workspace) |
| Copy date | 2026-08-28 |
| Copied | verbatim, byte for byte. Only the file's location differs; the module is dependency-free, so no import needed changing. |

## Recorded digest

    sha256(index.ts) = 182e5efe2876a459e877f6bd12728f8c047ac2319eb86c87615edba6214a6266

Re-hashed by `src/__tests__/atlas-vendored-contracts.test.ts`. A drift failure
is either a forbidden local edit or an un-renewed Atlas release — never
something to fix by editing the copy.

## What Home Flow uses from it

The request/result types, `REGISTERABLE_ENTITY_KINDS`, the id/type patterns and
`FORBIDDEN_ENTITY_FIELDS`. `parseEntityRegistration` and `resolveExisting` are
Atlas's own receiving logic; Home Flow keeps them only so the sender can be
checked against the same rules the receiver enforces.
