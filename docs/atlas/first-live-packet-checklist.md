# FIRST LIVE PACKET — checklist for the next session

Deliberately small. One disposable entity, one harmless event, one drain.
Nothing in this list runs today.

## 0. Preconditions (verify, do not assume)

- [ ] Atlas receiver verification result on hand, naming the accepted contract
      versions: `atlas-entity/v1`, `atlas-event/v1`, `atlas-knowledge/v1`.
- [ ] `HOMEFLOW_SUBJECT_HMAC_SECRET` present and unchanged. Changing it mints
      new references for the same subjects, which Atlas would read as new
      subjects. Treat it as permanent.
- [ ] `ATLAS_DRAIN_SECRET` present.
- [ ] `ATLAS_BASE_URL` set to the Atlas receiver.
- [ ] `ATLAS_HOMEFLOW_TOKEN` issued by Atlas for Home Flow.
- [ ] `ATLAS_CLIENT_ID` agreed with Atlas (default `home_flow`).
- [ ] Full suite green before touching the flag: 72 tests, build, typecheck.
- [ ] Outbox queue depth recorded (`/api/public/atlas/drain` health block) so
      the first live drain is known to be one row and not a backlog.

## 1. Turn sync on, briefly

- [ ] Set `ATLAS_SYNC_ENABLED=true`.
- [ ] Confirm the bridge reports transport `atlas-outbox` (it reports
      `local-event-log` while the flag is off).

## 2. One disposable subject

- [ ] Create a throwaway property through the normal guest walkthrough, with a
      real-but-meaningless address. Do not use a customer's home.
- [ ] Record its local id privately, and its masked `hf_property_…` reference.

## 3. One registration

- [ ] Let the walkthrough register that one entity.
- [ ] `atlas_entity_map`: exactly one row, `sync_status = synced`,
      `atlas_entity_id` populated, `attempts = 1`.
- [ ] Atlas side: one entity, origin `home_flow`, matching `external_ref`.

## 4. One harmless event

- [ ] Record a single room observation (a statement about daylight will do).
- [ ] `property_events`: the local row exists first.
- [ ] `atlas_outbox`: one row, `status = pending`,
      `contract_version = atlas-event/v1`.
- [ ] Inspect that queued payload by eye before draining. It must contain no
      address, coordinate, owner id, token, email, phone, note, storage path,
      URL, or raw uuid.

## 5. One drain

- [ ] `POST /api/public/atlas/drain` with the `x-atlas-drain-secret` header.
- [ ] Response reports `attempted: 1`, `synced: 1`, `rejected: 0`.
- [ ] Row moves `pending → synced`.

## 6. Atlas receipt verification

- [ ] Atlas holds one event, keyed on the same `idempotency_key`.
- [ ] Atlas's copy of `subject_ref` matches Home Flow's masked reference.
- [ ] Atlas's copy contains nothing identifying. Read it, do not infer it.

## 7. Replay / idempotency

- [ ] Drain again immediately. Home Flow should report `attempted: 0` (the row
      is no longer pending).
- [ ] Force one replay: set that row back to `pending` by hand and drain once.
- [ ] Atlas must still hold **one** event, not two. If it holds two, stop —
      the receiver is not de-duplicating on `idempotency_key`.

## 8. Forced Atlas outage

- [ ] Record a second harmless event.
- [ ] Point `ATLAS_BASE_URL` at an unreachable host, or have Atlas return 503.
- [ ] Drain. Expect `deferred: 1`, `status` stays `pending`, `attempts = 1`,
      `next_attempt_at` roughly 30s out.
- [ ] Confirm the walkthrough still completes normally during the outage: room
      reading, observations and pathways all work.

## 9. Recovery

- [ ] Restore `ATLAS_BASE_URL`, clear `next_attempt_at`, drain once.
- [ ] Row reaches `synced`. Atlas holds one event for it, not two.

## 10. Knowledge read

- [ ] Run one room reading and confirm a live `atlas-knowledge/v1` answer.
- [ ] `atlas_knowledge_cache` gains one row keyed by domain + question +
      contract + knowledge version.
- [ ] Break Atlas again and re-run: guidance must come back labelled
      `stale_cache`, with the same knowledge version — never new text.
- [ ] Clear the cache, keep Atlas broken, re-run: guidance section shows
      nothing. No invented principle, anywhere.

## 11. Close the flag

- [ ] Set `ATLAS_SYNC_ENABLED=false` unless continued live sync is explicitly
      approved in that session.
- [ ] Delete the disposable property.
- [ ] Re-run the suite. Record the outcome in the ledger.

## Abort conditions

Stop and leave sync off if any of these happen:

- Atlas stores two events for one `idempotency_key`.
- Anything identifying appears in Atlas's stored copy.
- `atlas_entity_id` changes value for a subject that already had one.
- A row reaches `failed` with a contract validation message.
- A walkthrough step breaks while Atlas is unreachable.
