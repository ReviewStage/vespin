import {
  type InboxMessage,
  type InboxThreadOlder,
  inboxThreadJoined,
  inboxThreadOlderSchema,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { Data, Effect, type Scope } from "effect";
import { type AppInboxThreadsOlder, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld, keptWhile } from "./held-kept.js";
import { type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";

const KEPT_THREADS = 32;

const KEPT_ROOM = 192 * 1024;

const KEPT_CHARACTERS = 256 * 1024;

const NOTHING_READ: InboxThreadOlder = { messages: [] };

export class InboxThreadOlderKey extends Data.Class<{
  readonly workspaceId: string;
  readonly itemId: string;
}> {}

export interface ThreadOlderPage {
  readonly messages: readonly InboxMessage[];
  readonly older: boolean;
}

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

function keptRun(rows: InboxThreadOlder): InboxThreadOlder {
  let size = JSON.stringify(rows).length;

  if (size <= KEPT_ROOM || rows.top === undefined) return rows;
  const messages = [...rows.messages];

  while (size > KEPT_ROOM && messages.length > 0) {
    const oldest = messages.shift();
    size -= JSON.stringify(oldest).length + 1;
  }

  const first = messages[0];

  return { top: rows.top, messages, next: first === undefined ? rows.top : first.id };
}

function keptThreadsOlder(
  store: HeldKeptStore | undefined,
): HeldKeeping<InboxThreadOlderKey, InboxThreadOlder> {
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

  if ("ephemeral" in kept) return kept;

  return {
    ...kept,
    keep: (key, rows) => (rows.top === undefined ? Effect.void : kept.keep(key, rows)),
  };
}

export interface ThreadsOlderDependencies {
  readonly gate: () => boolean;
  readonly held: HeldKeptStore | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
  readonly tell: (held: AppInboxThreadsOlder) => void;
}

export function heldThreadsOlder(
  dependencies: ThreadsOlderDependencies,
): Effect.Effect<
  HeldSlice<InboxThreadOlderKey> & HeldRows<InboxThreadOlderKey, InboxThreadOlder>,
  never,
  Scope.Scope
> {
  return heldSlice<typeof LIVE_READ.INBOX_THREAD_OLDER, InboxThreadOlderKey>({
    slice: LIVE_READ.INBOX_THREAD_OLDER,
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
    kept: keptWhile(keptThreadsOlder(dependencies.held), (key) =>
      dependencies.reachesWorkspace(key.workspaceId),
    ),
  });
}
