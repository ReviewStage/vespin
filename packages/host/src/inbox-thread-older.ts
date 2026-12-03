/**
 * inbox-thread-older.ts -- each Inbox thread's earlier pages the windows hold, read a page at a time below what the account's items carry of it, held by the host and kept across a launch behind Instant surfaces in the thread's workspace.
 *
 * The account's items carry a thread's newest `MAX_MESSAGES_READ` messages,
 * its first, and its open ask. A window drawing a thread that carries more
 * holds its earlier pages by the thread's workspace and the thread
 * (`AGENTS_INBOX_THREAD_OLDER_FOLLOW`), and asks for the page below the
 * oldest it draws as the reader nears it (`AGENTS_INBOX_THREAD_OLDER`),
 * which is laid here (`withThreadPage`): below the pages held where it was
 * read below their oldest, and in their place where it starts them afresh,
 * read below the carried run's start (their `top`). As the carried run
 * slides on, a window drawing the thread lays the messages it let go among
 * them, its new start their top (`inboxThreadOlderSlidOn`), so they join it
 * still.
 *
 * Which of them a window draws is the window's to say from what its items
 * carry (`inboxThreadOlderDrawn`): they join beneath the run while it still
 * holds their top. Where it does not, as after a stretch no window drew the
 * thread through, they are drawn not at all and read again from the run's
 * new start, the first page of which takes their place.
 *
 * Behind Instant surfaces in the thread's workspace the pages are kept on
 * the account's disk (`keptThreadsOlder`), the newest of them a bound
 * allows, so a window opening the thread after a relaunch draws them at once.
 * Nothing is kept or laid back with it off.
 */

import {
  type InboxMessage,
  type InboxThreadOlder,
  inboxThreadJoined,
  inboxThreadOlderSchema,
} from "@repo/features/inbox-wire";
import type { LIVE_READ } from "@repo/features/live-wire";
import { Data, Effect, type Scope } from "effect";
import { type AppInboxThreadsOlder, NO_KEYS_HELD } from "./app-state.js";
import { gatedKept, type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";

/** How many threads' earlier pages are kept, the most recently kept first. */
const KEPT_THREADS = 32;

/** The most characters of JSON one thread's kept pages come to; the oldest messages past it are left to be read again. */
const KEPT_ROOM = 192 * 1024;

/** The most characters one thread's kept pages may come to as written; one past it is not kept. */
const KEPT_CHARACTERS = 256 * 1024;

/** A thread's earlier pages before any is read. */
const NOTHING_READ: InboxThreadOlder = { messages: [] };

/** A thread's earlier pages as a window holds them: its workspace, whose Instant surfaces gates them, and the thread. */
export class InboxThreadOlderKey extends Data.Class<{
  readonly workspaceId: string;
  readonly itemId: string;
}> {}

/** A page of a thread's earlier messages as the service answered it: oldest first, and whether older ones stand below them. */
export interface ThreadOlderPage {
  readonly messages: readonly InboxMessage[];
  readonly older: boolean;
}

/**
 * `held` with `page`, read below `before`, laid: below the messages held
 * where it continues them (`continues`) from their oldest (`next`), and in
 * their place where it starts them afresh below `before`, the carried
 * run's start. Note that a continuation is judged by `next` alone, which a
 * slide of the run above them leaves standing while it moves their top, so
 * a page read across a reply still lands; one whose cursor they no longer
 * stand open at, as a late copy of a page another window already laid,
 * lays nothing, so it never takes their place.
 */
export function withThreadPage(
  held: InboxThreadOlder | undefined,
  read: { readonly before: string; readonly continues?: string | undefined },
  page: ThreadOlderPage,
): InboxThreadOlder | undefined {
  const { before, continues } = read;
  const oldest = page.messages[0]?.id;
  const next = page.older && oldest !== undefined ? { next: oldest } : undefined;

  if (continues === undefined) return { top: before, messages: page.messages, ...next };

  const top = held?.top;

  if (held === undefined || top === undefined || held.next !== before) return undefined;

  return { top, messages: inboxThreadJoined(held.messages, page.messages), ...next };
}

/** What `rows` keeps across a launch: its newest messages as far back as `KEPT_ROOM` allows, the page below them read again from the oldest kept. */
function keptRun(rows: InboxThreadOlder): InboxThreadOlder {
  let size = JSON.stringify(rows).length;

  if (size <= KEPT_ROOM || rows.top === undefined) return rows;
  const messages = [...rows.messages];

  while (size > KEPT_ROOM && messages.length > 0) {
    const oldest = messages.shift();
    size -= JSON.stringify(oldest).length + 1;
  }

  const first = messages[0];

  // Note that pages that keep no message are read again below their top.
  return { top: rows.top, messages, next: first === undefined ? rows.top : first.id };
}

/** Each thread's earlier pages kept in `store`, the newest few threads', at a version a change to what is kept bumps. Note that a thread no page was read of keeps nothing, so a short thread opened never takes the place of one whose pages were read. */
function keptThreadsOlder(store: HeldKeptStore): HeldKept<InboxThreadOlderKey, InboxThreadOlder> {
  const kept = keptHeld<InboxThreadOlderKey, InboxThreadOlder, InboxThreadOlder>(store, {
    read: "inbox-thread-older",
    version: 1,
    entries: KEPT_THREADS,
    characters: KEPT_CHARACTERS,
    keyOf: (key) => key.itemId,
    schema: inboxThreadOlderSchema,
    keptOf: keptRun,
    rowsOf: (rows) => rows,
  });

  return {
    ...kept,
    keep: (key, rows) => (rows.top === undefined ? Effect.void : kept.keep(key, rows)),
  };
}

export interface ThreadsOlderDependencies {
  /** Whether the account gate stands open, so a hold may answer. */
  readonly gate: () => boolean;
  /** Whether Instant surfaces is on in the workspace named, which keeping a thread's pages stands behind. */
  readonly instantIn: (workspaceId: string) => boolean;
  /** Where the pages are kept across a launch; none keeps nothing. */
  readonly held: HeldKeptStore | undefined;
  readonly tell: (held: AppInboxThreadsOlder) => void;
}

/**
 * The held lifetime over every thread's earlier pages the windows hold
 * (`heldSlice`), told whole on its slice. Note that a hold reads nothing of
 * the service: it answers what stands, the pages kept or read this session,
 * or none read, and the pages a window asks for are laid on it as they land
 * (`paged`), so what it keeps is what the service answered.
 */
export function heldThreadsOlder(
  dependencies: ThreadsOlderDependencies,
): Effect.Effect<
  HeldSlice<InboxThreadOlderKey> & HeldRows<InboxThreadOlderKey, InboxThreadOlder>,
  never,
  Scope.Scope
> {
  return heldSlice<typeof LIVE_READ.INBOX_THREAD_OLDER, InboxThreadOlderKey>({
    empty: NO_KEYS_HELD,
    path: (key) => [key.workspaceId, key.itemId],
    gate: dependencies.gate,
    follow: (_key, answers) =>
      Effect.andThen(
        Effect.sync(() => answers.answered(answers.rows() ?? NOTHING_READ)),
        Effect.never,
      ),
    tell: dependencies.tell,
    pause: true,
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : gatedKept(keptThreadsOlder(dependencies.held), (key) =>
            dependencies.instantIn(key.workspaceId),
          ),
  });
}
