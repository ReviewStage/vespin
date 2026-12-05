import { createHash } from "node:crypto";
import {
  CONVERSATION_PAGE,
  type ConversationPage,
  OVERVIEW_BOUNDS,
} from "@repo/features/agent-wire";
import { Option, Schema } from "effect";

export interface ConversationPaging {
  readonly page: ConversationPage;
  readonly cursor?: string | undefined;
}

interface PagedEntry {
  readonly subject: string | undefined;
  readonly threads: readonly { readonly id: string }[];
  readonly url: string;
}

export interface ConversationPageOf<Entry> {
  readonly conversation: readonly (Entry & { readonly id?: string })[];
  readonly earlier: number;
  readonly cursor?: string;
  readonly after?: string;
}

const PAGE_ENTRIES = OVERVIEW_BOUNDS.MAX_ENTRIES;

const CURSOR_REACH = 2 * OVERVIEW_BOUNDS.MAX_ENTRIES;

const DIGEST_CHARACTERS = 22;

const cursorSchema = Schema.fromJsonString(
  Schema.Tuple([Schema.String, Schema.String, Schema.String]),
);

const readCursor = Schema.decodeUnknownOption(cursorSchema);

function entryIdOf(entry: PagedEntry): string {
  return entry.subject ?? entry.threads[0]?.id ?? entry.url;
}

function digestOf(entries: readonly PagedEntry[]): string {
  return createHash("sha256")
    .update(JSON.stringify(entries))
    .digest("base64url")
    .slice(0, DIGEST_CHARACTERS);
}

function cursorOf(from: string, after: string, digest: string): string {
  return Buffer.from(JSON.stringify([from, after, digest])).toString("base64url");
}

function cursorRead(cursor: string): readonly [string, string, string] | undefined {
  return Option.getOrUndefined(readCursor(Buffer.from(cursor, "base64url").toString("utf8")));
}

export function conversationPage<Entry extends PagedEntry>(
  entries: readonly Entry[],
  left: number,
  paging: ConversationPaging | undefined,
): ConversationPageOf<Entry> {
  const ids = entries.map(entryIdOf);

  if (paging === undefined || new Set(ids).size !== ids.length) {
    const conversation = entries.slice(-PAGE_ENTRIES);

    return { conversation, earlier: entries.length - conversation.length + left };
  }

  const count = entries.length;

  const named = (from: number, to: number) =>
    entries.slice(from, to).map((entry, index) => ({ id: ids[from + index] ?? "", ...entry }));

  if (paging.page === CONVERSATION_PAGE.OLDER) {
    const below = paging.cursor === undefined ? -1 : ids.indexOf(paging.cursor);

    if (below < 0) return { conversation: [], earlier: left };
    const from = Math.max(0, below - PAGE_ENTRIES);

    return { conversation: named(from, below), earlier: from + left };
  }

  const cursorFrom = (from: number) => {
    const first = ids[from];
    const newest = ids[count - 1];

    return first === undefined || newest === undefined
      ? undefined
      : { cursor: cursorOf(first, newest, digestOf(entries.slice(from))) };
  };

  const whole = (): ConversationPageOf<Entry> => {
    const from = Math.max(0, count - PAGE_ENTRIES);

    return { conversation: named(from, count), earlier: from + left, ...cursorFrom(from) };
  };

  const read = paging.cursor === undefined ? undefined : cursorRead(paging.cursor);

  if (read === undefined) return whole();
  const [first, newest, digest] = read;
  const from = ids.indexOf(first);
  const at = ids.indexOf(newest);

  if (
    from < 0 ||
    at < from ||
    count - from > CURSOR_REACH ||
    count - 1 - at > PAGE_ENTRIES ||
    digestOf(entries.slice(from, at + 1)) !== digest
  ) {
    return whole();
  }

  return {
    conversation: named(at + 1, count),
    earlier: from + left,
    after: newest,
    ...cursorFrom(from),
  };
}
