# 06. Sync and offline

## Goals

- A tap is saved locally in under 50 ms and shown instantly.
- Entries reach other family devices in about 1 second when online.
- The app is fully usable offline for logging and viewing recent data.
- Two people logging at once never lose each other's data.
- The server is the source of truth; a lost or reset phone loses nothing that was synced.

## Local database (Dexie)

```ts
db.version(1).stores({
  entries: 'id, child_id, family_id, [child_id+start_at], updated_at, sync_state',
  outbox:  '++seq, entry_id, created_at',     // pending mutations, in order
  meta:    'key',                              // last_pulled_at per family, current user, etc.
  cache:   'key'                               // families, members, children, child_trackers snapshots
});
```

`sync_state`: `pending` | `synced` | `rejected`. Keep the last 120 days of entries locally per child (older ones fetched on demand for insights/export). This file is unchanged from the original design — only the network transport underneath it changed.

## Writing

1. Create/modify the entry in Dexie with `sync_state='pending'`, update `field_clock` for changed fields (see merge).
2. Append an outbox record `{ entry_id, op: 'upsert' }` (deletes are upserts with `deleted_at`).
3. UI reads from Dexie via live queries (`useLiveQuery`), so it updates at once.
4. The outbox worker runs on: app start, `online` event, every new outbox record, and every 30 s while visible. It sends pending entries in batches (max 50) to `POST /api/families/:familyId/entries/batch`, which applies the merge rule server-side in one transaction and returns `{ applied: Entry[], rejected: [{id, reason}] }`. The worker writes `applied` rows back to Dexie as `synced`.
5. An entry in `rejected` becomes `sync_state='rejected'`, is shown with a warning in the timeline, and the user can delete it.
6. On network errors (including the server being unreachable), use exponential backoff (1 s → 60 s).

iOS has no Background Sync, so the worker only runs while the app is open. That's acceptable: the app is usually open right after a tap. Show a small "Δεν έχει συγχρονιστεί" dot on the header if the outbox is non-empty for more than 2 minutes.

## Reading

- On start, on reconnect, and on every live-update signal (below): `GET /api/families/:familyId/entries?since=<cursor>` — returns entries changed since the cursor (including soft-deleted ones, so deletes propagate), plus day tags and the next cursor. The server re-checks from 10 seconds before the given cursor, so a commit that was still in flight when a previous pull ran isn't missed; merging is idempotent, so pulling the same row twice is harmless. With no cursor, it returns the last 120 days, or the grandparent's `history_days` window, or a teacher's granted window.
- **Live updates**: `GET /api/events` is a Server-Sent Events stream. Events carry no content, only `{"f":"<familyId>","k":"entries"|"family"}` — "something in this family's entries (or its members/children/settings) changed, go and pull it." Keeping the payload empty means there is exactly one place that ever decides who may see what (the pull endpoint above), not two. A heartbeat comment keeps the connection alive every 25 s; `EventSource` reconnects by itself, including through the Caddy reloads other apps on the server trigger.
- **Fallback pulls** (because a phone's network can be unreliable even with SSE "working"): on start, on the `online` event, when the page becomes visible again, and every 30 s while visible if the SSE stream isn't currently connected.
- Teachers only ever pull what their grant allows; the server filters by the grant on every pull, the same as any other read.

## Merge rule (per field, last writer wins with a hybrid logical clock)

Each entry carries `field_clock: { [field]: "<hlc>" }` where hlc = `<ms timestamp>-<counter>-<device id>`. Fields: `start_at`, `end_at`, `slot_key`, `place`, `note`, `photo_id`, `deleted_at`, and each key inside `attrs` as `attrs.<key>`.

- Merging two versions: for each field, keep the value with the greater clock.
- The batch endpoint does the same merge against the stored row, so the result is identical whichever device syncs first.
- `entry_history` keeps every overwritten value, so nothing is truly lost.
- `merge(a, b)` is a pure function in `shared/merge.ts` — **the same file, imported by both the server and the browser** — with unit tests: concurrent edits of different fields, same field, delete vs edit (delete wins if its clock is greater; an edit after delete resurrects only if its clock is greater, which is acceptable).

The server rejects or clamps any field clock more than 2 minutes ahead of server time, so a client can't make its values win forever (SEC-15).

Device clocks can be wrong. The HLC takes `max(local time, last seen hlc + 1)` so ordering stays consistent; additionally the server rejects `start_at` more than 10 minutes in the future.

## Non-entry data

Families, members, children, trackers config: read through TanStack Query with persistence to Dexie `cache` so they render offline. Writes to these require a connection (buttons show "Χρειάζεται σύνδεση" offline). An SSE event with `k:'family'` invalidates the matching queries.

## Presence (Phase 2, optional)

The SSE hub in `server/events.ts` already knows, in memory, which users are currently connected to which family's stream. Expose that as "who's online" in the header ("Η Μαρία είναι εδώ") — no separate presence channel needed.

## Tests

- Unit: merge, HLC ordering, outbox retry/backoff, child-day assignment for synced entries. `shared/merge.ts` and `shared/hlc.ts` are tested once and used by both the `web` and `server` Vitest projects.
- E2E (Playwright, two browser contexts as two parents, against a real running server and database): A logs lunch, B sees it within 2 s; both offline log different things, reconnect, both see both; A edits time while B edits amount offline, both changes survive; a removed member's pending entries are rejected.
