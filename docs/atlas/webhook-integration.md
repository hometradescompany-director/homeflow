# Atlas ↔ Home Flow webhook integration (Phase 2D, Home Flow side)

Home Flow records its own events first. Delivery to Atlas is a separate,
durable pass, so an unreachable Atlas never delays a customer's walkthrough —
it only leaves rows waiting.

## Contract

One envelope, `integration-envelope/v1`, in both directions
(`src/lib/integration/envelope.ts`). It carries identity (`event_id`), a causal
chain (`correlation_id`, `causation_id`), an `idempotency_key`, a `purpose`, a
`permission_context`, `provenance`, and a small `data` body.

`subject_id` is always an opaque HMAC reference (`hf_<type>_<32 hex>`). Raw
local ids, addresses, coordinates, photos, storage paths, and any owner or
occupant identity never cross the boundary — in either direction. Home Flow
refuses to send them and refuses to store them if Atlas sends them.

## Signature

`HMAC-SHA256` over the exact raw bytes:

```
<X-ET-Timestamp>.<X-ET-Delivery-ID>.<raw request body>
```

sent as `X-ET-Signature: v1=<hex>`, with `X-ET-Event-Type` and
`X-ET-Signature-Version` alongside. Freshness window defaults to 300 seconds
(`ATLAS_WEBHOOK_REPLAY_TOLERANCE_SECONDS`, clamped 30–900).

Two secrets, one per direction, so a leak in one direction cannot be used to
impersonate the other:

| Secret | Direction |
| --- | --- |
| `HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET` | Home Flow signs, Atlas verifies |
| `ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET` | Atlas signs, Home Flow verifies |
| `ATLAS_WEBHOOK_URL` | where Home Flow POSTs |
| `ATLAS_DRAIN_SECRET` | lets the scheduler run the delivery pass |

## Endpoints

| Route | Caller | Purpose |
| --- | --- | --- |
| `GET /api/public/v1/integrations/atlas/events` | anyone | the caller contract, self-check |
| `POST /api/public/v1/integrations/atlas/events` | Atlas | receive an event |
| `POST /api/public/v1/integrations/atlas/deliver` | scheduler | run one delivery pass |

Receiver replies: `202` accepted, `200` already seen, `401` signature problem,
`403` wrong direction or missing scope, `422` invalid envelope or forbidden
fields, `413` too large, `503` not configured, `500` Home Flow's fault (retry).

## Queue

The existing `atlas_outbox` carries this transport as
`transport = 'atlas_webhook'`; the older gateway rows are untouched and the two
drains never read each other's work. Attempts are capped at 6 with jittered
exponential backoff; a permanent refusal or an exhausted row becomes
`dead_letter` and waits for a human decision. Every attempt is recorded in
`integration_delivery_attempts`; every received event in
`integration_inbound_events`, which is immutable once written.

## What Atlas may and may not change

Acknowledgements (`atlas.event.accepted`, `atlas.sync.acknowledged`,
`atlas.processing.completed`, `atlas.processing.refused`) move Home Flow's own
delivery state — Home Flow's data about its own outbox.
`atlas.resync.requested` queues a `homeflow.sync.requested` event.

`atlas.finding.created`, `atlas.alert.created` and
`atlas.project-state.updated` are recorded and left `unmapped`: they would
touch customer-authored state, which Atlas does not own. A visible
disagreement, never a silent edit.

## Operating it

`/dev/integration` (administrators only) shows configuration presence, what is
waiting, what gave up, recent attempts, and what Atlas sent — including events
recorded but deliberately not applied — plus a replay button per stalled event.
Replay re-sends the stored envelope unchanged; only the counters move.

## Rotating a signing secret

A rotation is a period, not an instant: the caller cannot swap its secret at the
same microsecond we swap ours. Verification therefore accepts a small set of
*active* secrets (at most four) and refuses with `no_matching_secret` when none
of them produced the signature — distinct from `signature_mismatch`, which means
only one secret was active.

Inbound from Atlas, in order of preference:

- `ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET`
- `ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_NEXT`
- `ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_PREVIOUS`

Vendor webhooks, per source (`render`, `supplier`, `scheduler`):

- `HOMEFLOW_WEBHOOK_SECRET_<SOURCE>` (plus `_NEXT`, `_PREVIOUS`)
- `HOMEFLOW_WEBHOOK_SECRET` (plus `_NEXT`, `_PREVIOUS`) — the shared fallback

Any one variable may also hold several comma-separated secrets, which is how a
rotation is expressed when only one name is available.

Home Flow always *signs* outbound with the first active secret
(`HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET`, else `_NEXT`); Atlas accepts both during
the overlap.

Sequence: add the new secret as `_NEXT` on both sides → switch the sender to it
→ move the old value to `_PREVIOUS` → remove `_PREVIOUS` once no deliveries have
been verified against it.

## Replaying and auditing (admin, `/dev/integration`)

- **Recorded but not applied** lists every inbound event in `unmapped`,
  `conflict` or `refused` state, grouped by opaque subject reference, with the
  exact `event_id` and reason. Two actions: *try mapping again*, which re-runs
  the mapping step against the stored envelope and the verification outcome
  recorded at receipt (nothing is re-verified and no packet is sent), and *ask
  Atlas to resync*, which queues `homeflow.sync.requested` caused by that event.
- **Audit evidence** downloads one JSON bundle — outbound events, delivery
  attempts and the immutable received-event records — for a `correlation_id`
  and/or a time window. Inbound envelopes are exported redacted: field names and
  identities, never bodies.

## Contract version negotiation

Every inbound delivery declares its contract version, either in the
`X-ET-Envelope-Version` header or in the body's `event_version` field. Home Flow
checks that before parsing the body. A version it cannot read is refused with
`422` and the expected shape, so the caller can correct itself:

```json
{
  "accepted": false,
  "reason": "envelope_version_unsupported",
  "declared_version": "2",
  "expected": {
    "contract": "integration-envelope/v1",
    "supported_versions": ["1"],
    "version_field": "event_version",
    "version_header": "X-ET-Envelope-Version"
  }
}
```

A delivery with no declared version is refused as `envelope_version_missing`.

## Reading a rotation (administrators)

`/dev/webhooks` shows, per signing relationship, which of the three slots —
current, next, previous — is filled, which environment variable holds it, and a
one-way fingerprint so two slots can be compared. Secret values are never shown.

The "verify sample payload" helper checks a signature the caller already
produced and names the slot that matched. Home Flow never signs operator-supplied
bytes, because doing so would hand out a valid signature on request.

Operator surfaces (`/dev/integration`, `/dev/webhooks`, `/dev/snapshots`), the
replay actions and the audit export all require the database `admin` role; the
role check runs inside every server function, and the pages additionally refuse
to render for anyone else.
