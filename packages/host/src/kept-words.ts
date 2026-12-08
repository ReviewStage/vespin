import { inboxMessageWords } from "@repo/features/inbox-list-model";
import { INBOX_KEPT_WORDS_MOST_TOKENS } from "@repo/features/inbox-service-search";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type Parked, parked } from "./kept-parking.js";

const WORDS_SCHEMA = `CREATE TABLE IF NOT EXISTS message_words (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  words TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS message_words_thread ON message_words (thread_id)`;

const BATCH = 500;

type WordsValue = null | number | string;

type WordsCell = null | number | bigint | string | Uint8Array;

export interface KeptWordsDatabase {
  readonly exec: (sql: string) => Promise<void>;
  readonly run: (sql: string, params: readonly WordsValue[]) => Promise<void>;
  readonly all: (
    sql: string,
    params: readonly WordsValue[],
  ) => Promise<readonly Readonly<Record<string, WordsCell>>[]>;
  readonly close: () => Promise<void>;
}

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
}

interface OpenWords {
  readonly database: KeptWordsDatabase;
  readonly words: KeptWords;
}

export interface HeardWords extends KeptWords {
  readonly heard: (listener: () => void) => () => void;
}

const NONE_SAYING: ReadonlyMap<string, readonly string[]> = new Map();

function batched<Row>(rows: readonly Row[]): readonly (readonly Row[])[] {
  const batches: Row[][] = [];

  for (let start = 0; start < rows.length; start += BATCH) {
    batches.push(rows.slice(start, start + BATCH));
  }

  return batches;
}

export function messageWordsOf(item: InboxItem): readonly MessageWords[] {
  return (item.thread ?? []).map((message) => ({
    messageId: message.id,
    threadId: item.id,
    words: inboxMessageWords(message).join("\n").toLowerCase(),
  }));
}

export async function keptWordsIn(database: KeptWordsDatabase): Promise<KeptWords> {
  await database.exec(WORDS_SCHEMA);
  let queue: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(step: () => Promise<T>): Promise<T> => {
    const next = queue.then(step, step);
    queue = next.catch(() => undefined);

    return next;
  };

  const written = async (rows: readonly MessageWords[]) => {
    for (const batch of batched(rows)) {
      await database.run(
        `INSERT OR REPLACE INTO message_words (message_id, thread_id, words)
         SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
         FROM json_each(?)`,
        [JSON.stringify(batch.map((row) => [row.messageId, row.threadId, row.words]))],
      );
    }
  };

  const deleted = async (threadIds: readonly string[]) => {
    for (const batch of batched(threadIds)) {
      await database.run(
        "DELETE FROM message_words WHERE thread_id IN (SELECT value FROM json_each(?))",
        [JSON.stringify(batch)],
      );
    }
  };

  const transaction = (step: () => Promise<void>) =>
    inTurn(async () => {
      await database.exec("BEGIN IMMEDIATE");

      try {
        await step();
        await database.exec("COMMIT");
      } catch (cause) {
        await database.exec("ROLLBACK");
        throw cause;
      }
    });

  return {
    replaced: (rows) =>
      transaction(async () => {
        await database.exec("DELETE FROM message_words");
        await written(rows);
      }),
    rewritten: (threadIds, rows) =>
      transaction(async () => {
        await deleted(threadIds);
        await written(rows);
      }),
    threadsSaying: (typed) => {
      const tokens = typed.slice(0, INBOX_KEPT_WORDS_MOST_TOKENS);

      if (tokens.length === 0) return Promise.resolve(NONE_SAYING);

      const bits = tokens
        .map((_, place) => `MAX(instr(words, ?${place + 1}) > 0) * ${2 ** place}`)
        .join(" + ");

      const any = tokens.map((_, place) => `instr(words, ?${place + 1}) > 0`).join(" OR ");

      return inTurn(async () => {
        const rows = await database.all(
          `SELECT thread_id, ${bits} AS said FROM message_words WHERE ${any} GROUP BY thread_id`,
          tokens,
        );

        return new Map(
          rows.map((row) => {
            const said = Number(row.said);

            return [
              String(row.thread_id),
              tokens.filter((_, place) => (said & (2 ** place)) !== 0),
            ];
          }),
        );
      });
    },
  };
}

async function openWordsIn(database: KeptWordsDatabase): Promise<OpenWords> {
  try {
    return { database, words: await keptWordsIn(database) };
  } catch (cause) {
    await database.close().catch(() => undefined);
    throw cause;
  }
}

export async function parkedWords(
  opening: () => Promise<KeptWordsDatabase>,
): Promise<Parked<OpenWords>> {
  const first = await openWordsIn(await opening());

  return parked(
    first,
    async () => openWordsIn(await opening()),
    ({ database }) => database.close(),
  );
}

export function keptWordsThrough(words: Parked<OpenWords>): KeptWords {
  return {
    replaced: (rows) => words.use((open) => open.words.replaced(rows)),
    rewritten: (threadIds, rows) => words.use((open) => open.words.rewritten(threadIds, rows)),
    threadsSaying: (tokens) => words.use((open) => open.words.threadsSaying(tokens)),
  };
}

export function heardWords(now: () => KeptWords): HeardWords {
  const listeners = new Set<() => void>();

  const told = (write: Promise<void>) =>
    write.finally(() => {
      for (const listener of listeners) listener();
    });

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
  };
}

export function keptWordsOnceOpen(opening: Promise<KeptWords>): KeptWords {
  const kept = opening.catch(() => keptWordsInMemory());

  return {
    replaced: (rows) => kept.then((words) => words.replaced(rows)),
    rewritten: (threadIds, rows) => kept.then((words) => words.rewritten(threadIds, rows)),
    threadsSaying: (tokens) => kept.then((words) => words.threadsSaying(tokens)),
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
