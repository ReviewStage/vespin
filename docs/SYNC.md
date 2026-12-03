# Sync: how a surface reads and keeps what it draws

This is the contract every surface that draws data from the service obeys:
a list, a page, a transcript, a settings section. It says what a surface
may draw while the service has not answered, what it draws when a read
fails, and how often what it draws may move. A change to a read, a follow,
or a surface that draws one is reviewed against these rules.

Each rule names what holds it, as `AGENTS.md` § Testing does:
`[check: …]` is a test or lint rule that fails the build, `[review]` is held
by the reader alone. Move a rule from `[review]` to a check wherever one can
hold it.

## The path a read takes

The service answers a read (`/api/live/*`); the host follows it and lays
each answer on its slice of the app-state document (`heldSlice`,
`packages/host/src/live-collection.ts`); the panel draws the document
(`useHeld`, `packages/panel/src/live-reads.ts`). A surface never asks the
service itself and never chooses between what the device kept and the
network: it reads what the host holds, and the host decides.

## 1. Draw what the device kept first

A read the device kept from an earlier launch is drawn before the service
answers, marked kept, and the service's answer replaces it in place. A
skeleton is drawn only for a read this device has never answered.

- `[review]` A new held read declares what it keeps (`HeldKeeping`,
  `packages/host/src/held-kept.ts`), a store or `NOT_KEPT` with why. The
  type makes the declaration required; choosing a store wherever the read's
  rows can be kept is the reviewer's.
- `[review]` A surface draws the kept rows it is handed. It never waits on
  the live answer (`standing === LIVE`) to draw what it holds; only a
  judgment that a missing row is really gone waits on it, since a kept list
  is an earlier session's (`taskListStanding`,
  `packages/host/src/held-read.ts`).
- Known gap: a read whose kept copy is drawn behind the Instant surfaces
  experiment (`HeldKept.behindExperiment`) draws nothing kept in a
  workspace where it is off, and waits on the service as before.

## 2. A drawn surface never returns to loading

Once a read holds rows, kept or live, nothing but a refusal for good (the
thing was deleted, or is no longer reached) takes them away. A failure to
answer, Try again, a refetch, the window coming forward, and a reconnect
each leave the rows drawn. A failure while rows stand is said once, by the
app's offline notice, never by an error state or a spinner over the
surface.

- `[check: packages/host/src/live-collection.test.ts]` A held read with a
  kept copy is driven through failures, Try again, an answer, the account
  gate opening again (a reconnect), and a second hold of the same key (a
  refetch as another window holds it), and every slice the host tells on
  the way is read as a surface reads it (`heldRead`). It fails if any tell
  after the first draw stands as never read or failed, so a read laid
  unread for a single tell, a flash a window would paint, fails as surely
  as one left unread.
- `[review]` The window coming forward, and every read outside
  `heldSlice` (`heldFetch`, the task list's follow), keep their rows the
  same way; nothing drives them yet.
- `[review]` A held read stands as one of four (`HELD_STANDING`): `KEPT`,
  `LIVE`, `NEVER`, `NEVER_FAILED`. Only `NEVER` draws a skeleton, and only
  `NEVER_FAILED` draws an error with Try again. A surface that draws a
  skeleton or an error from anything else breaks this rule.
- `[review]` A read outside the held path (a plain `useQuery`) keeps its
  last data while it refetches (`placeholderData: keepPreviousData` or the
  query's own data), and shows a refetch failure beside that data, never in
  its place.

## 3. One read contract

A surface reads a held read through `useHeld` (the panel's, or the iOS
app's) and draws from its `HeldRead`, nothing beside it. It never reads the query's own `isPending`,
`isError`, or `isFetching` to decide what to draw, since those describe one
fetch, not what the device holds.

- `[check: vespin/no-follow-outside-host-read]` In `packages/panel` and
  `packages/ui`, only `live-reads.ts` opens a follow.
- `[review]` The iOS app reads the document through its own `useHeld`
  (`apps/mobile/src/host/use-held.ts`), which draws through the same
  `heldRead`; the lint rule does not watch `apps/`.
- `[review]` A new read is added as `live-reads.ts` says: its factory, its
  Try again, and its follow, and nothing else.

## 4. An answer moves only what changed

A new answer replaces what is drawn in place. A row that did not change
keeps its identity, so it does not draw again, and a row does not move
unless its order changed.

- `[review]` The document and the queries over it share structure
  (`shareAppState`), so an answer that left a read alone passes it by
  identity. A read that rebuilds its rows on every answer breaks this.
- `[review]` A page of older rows is laid above what is drawn and keeps the
  visible content where it is; it never replaces the newest page, and the
  newest page never replaces older rows already drawn.
- `[review]` A list keeps its sort stable across answers: rows that tie keep
  the order they were drawn in.

## 5. Commit at most once per frame

What a surface draws moves at most once per animation frame, however fast
answers land. A burst of answers is drawn as one.

- `[review]` The host batches draws a follow asks within one tick
  (`drawnPerTick`, `DRAW_TICK`), and a member's own write draws at once.
- `[review]` A reader runs again only when its own read moved: a selector
  over the document compares what it picks, so a delivery that changed
  another read draws nothing here.
- `[review]` Streaming text is committed per frame and the part already
  drawn is not parsed again on each commit.

## When a fix lands

A flash or jump fixed in one surface is fixed at the layer every surface
reads through (the host's slice, `heldRead`, `useHeld`) wherever it can be,
and the test above gains the step that reproduced it, so the fix stops
regressing.
