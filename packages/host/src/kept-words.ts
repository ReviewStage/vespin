import { inboxMessageWords } from "@repo/features/inbox-list-model";
import { INBOX_KEPT_WORDS_MOST_TOKENS } from "@repo/features/inbox-service-search";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { Array as Arr, Effect, Latch } from "effect";
import { type AccountSql, accountSqlOver, inOneTurn } from "./account-sql.js";
import { KeptStoreClosed, type Parked, type Parking, parked } from "./kept-parking.js";
import type { SqlitePrimitives } from "./kept-sqlite.js";

export const WORDS_TABLE = "message_words";

const WORDS_SCHEMA = `CREATE TABLE IF NOT EXISTS message_words (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  words TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS message_words_thread ON message_words (thread_id)`;

const BATCH = 500;

export type KeptWordsDatabase = SqlitePrimitives;

export interface MessageWords {
  readonly messageId: string;
  readonly threadId: string;
  readonly words: string;
}

export interface KeptWords {
  readonly replaced: (rows: readonly MessageWords[]) => Promise<void>;
  readonly rewritten: (
    threadIds: readonly string[],
    rows: readonly MessageWords[],
  ) => Promise<void>;
  readonly threadsSaying: (
    tokens: readonly string[],
  ) => Promise<ReadonlyMap<string, readonly string[]>>;
  readonly movedWithRows?: ((listener: () => void) => () => void) | undefined;
}

interface OpenWords {
  readonly database: KeptWordsDatabase;
  readonly words: KeptWords;
}

export interface HeardWords extends KeptWords {
  readonly heard: (listener: () => void) => () => void;
  readonly moved: () => void;
}

const NONE_SAYING: ReadonlyMap<string, readonly string[]> = new Map();

export function messageSaid(message: InboxMessage): string {
  return inboxMessageWords(message).join("\n").toLowerCase();
}

export function messageWordsOf(item: InboxItem): readonly MessageWords[] {
  return (item.thread ?? []).map((message) => ({
    messageId: message.id,
    threadId: item.id,
    words: messageSaid(message),
  }));
}

export async function keptWordsIn(sql: AccountSql): Promise<KeptWords> {
  await sql.batch([{ sql: WORDS_SCHEMA }]);

  const written = (rows: readonly MessageWords[]) =>
    Arr.chunksOf(rows, BATCH).map((batch) => ({
      sql: `INSERT OR REPLACE INTO message_words (message_id, thread_id, words)
         SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
         FROM json_each(?)`,
      params: [JSON.stringify(batch.map((row) => [row.messageId, row.threadId, row.words]))],
    }));

  const deleted = (threadIds: readonly string[]) =>
    Arr.chunksOf(threadIds, BATCH).map((batch) => ({
      sql: "DELETE FROM message_words WHERE thread_id IN (SELECT value FROM json_each(?))",
      params: [JSON.stringify(batch)],
    }));

  return {
    replaced: (rows) => sql.batch([{ sql: "DELETE FROM message_words" }, ...written(rows)]),
    rewritten: (threadIds, rows) => sql.batch([...deleted(threadIds), ...written(rows)]),
    threadsSaying: async (typed) => {
      const tokens = typed.slice(0, INBOX_KEPT_WORDS_MOST_TOKENS);

      if (tokens.length === 0) return NONE_SAYING;

      const bits = tokens
        .map((_, place) => `MAX(instr(words, ?${place + 1}) > 0) * ${2 ** place}`)
        .join(" + ");

      const any = tokens.map((_, place) => `instr(words, ?${place + 1}) > 0`).join(" OR ");

      const rows = await sql.all(
        `SELECT thread_id, ${bits} AS said FROM message_words WHERE ${any} GROUP BY thread_id`,
        tokens,
      );

      return new Map(
        rows.map((row) => {
          const said = Number(row.said);

          return [String(row.thread_id), tokens.filter((_, place) => (said & (2 ** place)) !== 0)];
        }),
      );
    },
  };
}

async function openWordsIn(database: KeptWordsDatabase): Promise<OpenWords> {
  try {
    return { database, words: await keptWordsIn(accountSqlOver(inOneTurn(database))) };
  } catch (cause) {
    await database.close().catch(() => undefined);
    throw cause;
  }
}

export interface WordsOnFirstUse extends Parking {
  readonly words: KeptWords;
  readonly close: () => Promise<void>;
}

function keptWordsThrough(words: Parked<OpenWords>): KeptWords {
  return {
    replaced: (rows) => words.use((open) => open.words.replaced(rows)),
    rewritten: (threadIds, rows) => words.use((open) => open.words.rewritten(threadIds, rows)),
    threadsSaying: (tokens) => words.use((open) => open.words.threadsSaying(tokens)),
  };
}

export function wordsOnFirstUse(opening: () => Promise<KeptWordsDatabase>): WordsOnFirstUse {
  const reopen = async () => openWordsIn(await opening());
  const front = Latch.makeUnsafe(true);
  let away = false;
  let ended = false;
  let opened: Promise<Parked<OpenWords>> | undefined;

  const firstUsed = async () => {
    while (away && !ended) await Effect.runPromise(front.await);

    if (ended) throw new KeptStoreClosed();
    opened = reopen().then((first) => parked(first, reopen, ({ database }) => database.close()));

    return keptWordsThrough(await opened);
  };

  const standing = () => opened?.catch(() => undefined);

  return {
    words: keptWordsOnceOpen(firstUsed),
    park: async () => {
      away = true;
      front.closeUnsafe();
      await (await standing())?.park();
    },
    resume: async () => {
      away = false;
      front.openUnsafe();
      await (await standing())?.resume();
    },
    close: async () => {
      ended = true;
      front.openUnsafe();
      await (await standing())?.close();
    },
  };
}

export function heardWords(now: () => KeptWords): HeardWords {
  const listeners = new Set<() => void>();

  const moved = () => {
    for (const listener of listeners) listener();
  };

  const told = (write: Promise<void>) => write.finally(moved);

  return {
    replaced: (rows) => told(now().replaced(rows)),
    rewritten: (threadIds, rows) => told(now().rewritten(threadIds, rows)),
    threadsSaying: (tokens) => now().threadsSaying(tokens),
    heard: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    moved,
  };
}

export function keptWordsOnceOpen(opening: () => Promise<KeptWords>): KeptWords {
  let opened: Promise<KeptWords> | undefined;

  const kept = () => {
    opened ??= opening().catch(() => keptWordsInMemory());

    return opened;
  };

  return {
    replaced: (rows) => kept().then((words) => words.replaced(rows)),
    rewritten: (threadIds, rows) => kept().then((words) => words.rewritten(threadIds, rows)),
    threadsSaying: (tokens) => kept().then((words) => words.threadsSaying(tokens)),
  };
}

export function keptWordsInMemory(): KeptWords {
  const kept = new Map<string, MessageWords>();

  const put = (rows: readonly MessageWords[]) => {
    for (const row of rows) kept.set(row.messageId, row);
  };

  return {
    replaced: async (rows) => {
      kept.clear();
      put(rows);
    },
    rewritten: async (threadIds, rows) => {
      const rewriting = new Set(threadIds);

      for (const [id, row] of kept) if (rewriting.has(row.threadId)) kept.delete(id);
      put(rows);
    },
    threadsSaying: async (typed) => {
      const tokens = typed.slice(0, INBOX_KEPT_WORDS_MOST_TOKENS);

      if (tokens.length === 0) return NONE_SAYING;
      const saying = new Map<string, Set<string>>();

      for (const { threadId, words } of kept.values()) {
        const said = tokens.filter((token) => words.includes(token));

        if (said.length === 0) continue;
        const was = saying.get(threadId) ?? new Set();

        for (const token of said) was.add(token);
        saying.set(threadId, was);
      }

      return new Map([...saying].map(([threadId, said]) => [threadId, [...said]] as const));
    },
  };
}
