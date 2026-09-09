# Vendor webhooks — `POST /api/public/webhooks/:source`

Three callers are accepted: `render`, `supplier`, `scheduler`. Anything else is
`404` before a byte is parsed. This endpoint is for machines Home Flow has
agreed a contract with; the Atlas link is separate and documented in
`docs/atlas/webhook-integration.md`.

## Retrieving the contract

```bash
curl -s https://<host>/api/public/webhooks/render | jq
```

`GET` returns the live contract: the sources, the event names each source may
send, the header names, the signature scheme, the replay window, the size cap,
and the meaning of every status code. It is generated from the same code that
enforces them, so it cannot drift from what the endpoint actually does.

## Signature

```
X-Homeflow-Timestamp: <unix seconds>
X-Homeflow-Signature: <hex HMAC-SHA256>          # `sha256=<hex>` also accepted
```

The signature covers `<timestamp>.<raw request body>` — the exact bytes sent,
never a re-serialised object — keyed with `HOMEFLOW_WEBHOOK_SECRET`, and is
compared in constant time. Deliveries signed more than **300 seconds** from now
are refused in either direction, so a captured request cannot be replayed later.

```bash
SECRET="$HOMEFLOW_WEBHOOK_SECRET"
BODY='{"event_id":"render-7f3c","event":"render.completed","occurred_at":"2026-08-28T02:14:00Z","reference":"11111111-2222-3333-4444-555555555555","data":{"image_url":"https://cdn.example.com/r/7f3c.png","room":"kitchen"}}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/.* //')

curl -sS -X POST https://<host>/api/public/webhooks/render \
  -H 'Content-Type: application/json' \
  -H "X-Homeflow-Timestamp: $TS" \
  -H "X-Homeflow-Signature: $SIG" \
  --data "$BODY"
```

## Idempotency

Every event carries its own `event_id`. Home Flow keeps one receipt per
`(source, event_id)` — enforced by a unique index, not by application memory —
so a caller may retry as often as it needs to:

- first delivery → `202 {"accepted":true,"duplicate":false,"handling":"applied"}`
- any redelivery → `200 {"accepted":true,"duplicate":true}` and nothing is applied again

The `event_id` is the identity, not the body. A caller that resends the same
event id with a changed body is telling Home Flow "this is the same event", and
the first version stands. Send a new event id when something genuinely changed.

If handling fails after the receipt is written, the answer is `500` and the
receipt is marked `refused` with the reason. Retrying is safe — the retry is
recognised as a duplicate.

## Envelope

| Field | Required | Notes |
| --- | --- | --- |
| `event_id` | yes | 8–200 chars of `A–Z a–z 0–9 . _ : -`; the idempotency key |
| `event` | yes | dotted lowercase, must belong to this source |
| `occurred_at` | yes | ISO-8601 |
| `reference` | no | your reference for the subject; a property id where one applies |
| `correlation_id` | no | echoed into every log line for this delivery |
| `data` | yes | shaped per event, below |

## Events and sample payloads

### `render`

```json
{
  "event_id": "render-7f3c",
  "event": "render.completed",
  "occurred_at": "2026-08-28T02:14:00Z",
  "reference": "11111111-2222-3333-4444-555555555555",
  "correlation_id": "walkthrough-8821",
  "data": {
    "image_url": "https://cdn.example.com/r/7f3c.png",
    "room": "kitchen",
    "prompt_version": "twin-skin-3"
  }
}
```

Attaches the render to that property as evidence (`ai_render`) and adds a
`render.completed` entry to the property timeline. `image_url` must be https.

```json
{
  "event_id": "render-7f3d",
  "event": "render.failed",
  "occurred_at": "2026-08-28T02:15:00Z",
  "reference": "11111111-2222-3333-4444-555555555555",
  "data": { "reason": "upstream model timed out" }
}
```

Recorded on the timeline. A failed render is part of the path, so it is kept
rather than dropped.

If `reference` is not a property id the receipt is kept and marked `unmapped`:
the delivery is not lost, it simply has no subject here.

### `supplier`

```json
{
  "event_id": "sup-2026-08-28-0193",
  "event": "supplier.price.updated",
  "occurred_at": "2026-08-28T02:00:00Z",
  "data": {
    "sku": "TILE-CONCRETE-600",
    "price": 42.5,
    "currency": "AUD",
    "available": true,
    "supplier": "Northside Tiles"
  }
}
```

```json
{
  "event_id": "sup-2026-08-28-0194",
  "event": "supplier.stock.changed",
  "occurred_at": "2026-08-28T02:05:00Z",
  "data": { "sku": "TILE-CONCRETE-600", "available": false, "lead_time_days": 21 }
}
```

Both add a `supplier_api` observation against the material identity carrying
that SKU. A supplier adds to what is known about supply; it never edits the
material identity a person authored. An unrecognised SKU is `unmapped`.

### `scheduler`

```json
{ "event_id": "cron-2026-08-28T02:00Z", "event": "scheduler.drain.requested", "occurred_at": "2026-08-28T02:00:00Z", "data": { "limit": 25 } }
```

Runs one outbound Atlas delivery pass. Because the event id is the schedule
slot, a doubled cron tick cannot run the pass twice.

```json
{ "event_id": "cron-heartbeat-2026-08-28T02:00Z", "event": "scheduler.heartbeat", "occurred_at": "2026-08-28T02:00:00Z", "data": {} }
```

## Responses

| Status | Meaning | Retry? |
| --- | --- | --- |
| `202` | accepted and handled | no |
| `200` | already received | no |
| `400` | body is not JSON | fix and resend |
| `401` | signature missing, stale or wrong | fix the signing |
| `404` | unknown source | fix the URL |
| `413` | body over 64 KiB | send less |
| `422` | envelope, event name, or event data rejected — `problems` names each one | fix and resend |
| `500` | Home Flow could not handle it | yes, safely |
| `503` | signing secret not configured | yes, later |

Bodies are receipts, not mirrors: nothing you sent is echoed back.

## Logging and alerts

Each decision emits one JSON line carrying `at`, `boundary: "webhook"`,
`action`, `source`, `reasonCode`, and — when known — `eventId`, `event`,
`correlationId`, `receiptId`, and the Zod `problems`. Payload bodies, URLs and
signatures are never logged, so a log line can be shared without leaking what a
customer sent.

Actions: `webhook.received`, `webhook.accepted`, `webhook.applied`,
`webhook.unmapped`, `webhook.duplicate`, `webhook.rejected`, `webhook.failed`.

Refusals (`webhook.rejected`) and handling failures (`webhook.failed`) also
reach any hook registered with `onWebhookAlert` from
`src/lib/webhooks/log.server.ts`:

```ts
import { onWebhookAlert } from "@/lib/webhooks/log.server";

const stop = onWebhookAlert((alert) => {
  // alert.at, alert.source, alert.reasonCode, alert.correlationId, alert.problems
});
```

A hook that throws is contained: an alert channel failing must never fail the
delivery it describes.

## Where the code lives

| File | Owns |
| --- | --- |
| `src/lib/webhooks/verify.server.ts` | the signature scheme and replay window |
| `src/lib/webhooks/payloads.ts` | the per-source event vocabularies (pure) |
| `src/lib/webhooks/receive.server.ts` | order of guards, receipts, deduplication |
| `src/lib/webhooks/handlers.server.ts` | what each source is allowed to change |
| `src/lib/webhooks/log.server.ts` | structured lines and the alert seam |
| `src/routes/api/public/webhooks/$source.ts` | the HTTP door and the `GET` contract |
| `src/__tests__/webhook-source-handlers.test.ts` | the behaviour above, asserted |

## Rate limiting

Every inbound delivery is counted per source **and** per tenant before its body
is read. The tenant comes from the `x-homeflow-tenant` header; callers that send
none share the `default` bucket.

| Source | Allowance |
| --- | --- |
| render | 120 / 60s |
| supplier | 60 / 60s |
| scheduler | 60 / 60s |

A caller over its allowance receives `429` with `Retry-After`,
`X-RateLimit-Limit` and `X-RateLimit-Remaining: 0`. `GET /api/public/webhooks/:source`
publishes the current allowances. Rate-limit hit counts (total, by source, by
tenant) appear on `/dev/webhooks` and in its JSON metrics export.

## Operator tools on /dev/webhooks

- **Correlation search** — paste a correlation id to pull up every related
  receipt; each receipt's correlation id is also clickable.
- **Re-run diff** — "Compare re-runs" shows, per attempt, whether the payload
  hash stayed identical and which decoded envelope fields moved
  (processing state, detail, applied timestamp). A hash that changed is flagged
  loudly: a replay reads stored bytes, so it never should.
- **CSV export** — downloads the filtered receipts plus this instance's replay
  attempts with `receipt_id`, `attempt_id`, `source`, `outcome`,
  `correlation_id`, `timestamp` and `payload_sha256`.

Replay attempts are held in worker memory (newest 200); receipts remain the
durable record.
