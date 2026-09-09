# RPC signature snapshot

`docs/db/rpc-signatures.json` is a checked-in snapshot of every database function
the app calls: its argument list, return type, and the RLS-relevant settings
(`SECURITY DEFINER`, `search_path`). `src/__tests__/rpc-signature-snapshot.test.ts`
fails when the migrations no longer match it, so an argument rename, a new
parameter, or a dropped `search_path` cannot land unnoticed.

## Commands

| Command | What it does |
| --- | --- |
| `npm run db:verify-rpc` | Runs only the snapshot test. Fastest way to see whether you drifted. |
| `npm run db:diff-rpc` | Regenerates in-memory and prints a diff against the committed snapshot. Writes nothing. |
| `npm run db:snapshot-rpc` | Rewrites `docs/db/rpc-signatures.json` from the current migrations. Accept a diff only after reviewing it. |
| `npm run db:audit-portal` | Lists `portal_*` functions in the migrations and the live schema. Used to settle cross-project CI mismatches. |

## Regenerating locally

1. Make the migration change first — the snapshot is derived from `supabase/migrations`, never hand-edited.
2. `npm run db:diff-rpc` and read the diff.
3. If, and only if, every line is a change you intended, run `npm run db:snapshot-rpc`.
4. `npm run db:verify-rpc` to confirm it is clean, then commit the migration and the snapshot together in the same change.

## Reviewing a diff safely

Treat these as stop-and-think, not rubber stamps:

- **An argument removed or reordered.** Callers pass positionally in places; a
  reorder is a silent behaviour change. Prefer adding a new function.
- **A new argument that identifies an actor or customer.** If a caller can now
  pass who they are, the function must derive that from `auth.uid()` instead.
- **`security_definer` flipping to true.** The function now runs with the
  owner's rights and bypasses RLS. It needs an explicit in-body permission check.
- **`search_path` disappearing or widening.** A definer function without a
  pinned `search_path` is hijackable via a shadowing schema.
- **A return type widening.** Confirm the extra columns are not rows or fields
  the caller's policies would otherwise have withheld.

If a diff appears that you did not author, do not re-snapshot. Find the
migration that caused it first — an unexplained snapshot change is the signal
the test exists for.
