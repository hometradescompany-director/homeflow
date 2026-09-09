# Atlas wire-shape snapshots

`docs/atlas/wire-shapes.json` is the committed shape of every request Home Flow
sends to Atlas: field paths and value types for `atlas-entity/v1` registrations
and `atlas-event/v1` events. Values are never snapshotted — they are masked
HMAC references and differ every run.

## Commands

| Command | What it does |
| --- | --- |
| `npm run atlas:diff-shapes` | Prints a diff of the generated shapes against the committed snapshot. Writes nothing; exits non-zero on drift. |
| `npm run atlas:shapes` | Rewrites `docs/atlas/wire-shapes.json`. Only after reviewing the diff. |
| `npm run ci:contracts` | The CI gate: vendored-contract byte-identity, wire-shape drift, forbidden fields, and the `room_observation` boundary. |

## Reviewing drift

- **A new field path.** Ask what it carries. If it could ever hold a place, a
  person or a file, it does not belong on the wire.
- **A field path disappearing.** Atlas may be relying on it. Confirm on the
  Atlas side before accepting.
- **A type change** (`string` → `object`, `number` → `null`). Atlas validates
  types on arrival; this is a silent rejection waiting to happen.

## Replaying a real walkthrough

Set `ATLAS_RECORD_REQUESTS=true` and run a walkthrough. Every request Home Flow
builds is captured in memory exactly as it would be sent, and
`diffAgainstShapes()` compares that transcript against the committed snapshot.
Nothing is written to the database and no request leaves the process — the
recorder is a verification instrument, not a queue.
