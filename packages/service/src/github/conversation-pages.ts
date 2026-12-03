/**
 * conversation-pages.ts -- a pull request's conversation cut into the page a client reads: the newest entries up to the bound, the newest past a cursor its last answer named, or the page older than an entry.
 *
 * The conversation is read whole from GitHub on every ask, so a page costs
 * GitHub nothing more; what it spares is the wire. A client that names no
 * page, as every build before paging, is answered the newest entries up to
 * the bound and how many earlier ones there are, as before, with no id and
 * no cursor. A client that reads in pages is answered each entry with its
 * id, and with the newest page a cursor naming where that page began, its
 * newest entry, and a digest of the entries from one to the other. Asked
 * again past that cursor, the service answers only the entries newer than
 * its newest, and that they follow it (`after`), where the entries it names
 * still stand as they were digested; else it answers the newest page whole,
 * which the client joins by id. Note that the cursor names no time or
 * order of its own, so an entry amended, removed, or placed among those
 * the client holds moves the digest and is answered whole, and a delta is
 * only ever entries laid after the newest held.
 */

import { createHash } from "node:crypto";
import {
  CONVERSATION_PAGE,
  type ConversationPage,
  OVERVIEW_BOUNDS,
} from "@repo/features/agent-wire";
import { Option, Schema } from "effect";

/** Which page a client asks, and the cursor it is read past (the newest) or the entry it is read below (an older one). */
export interface ConversationPaging {
  readonly page: ConversationPage;
  readonly cursor?: string | undefined;
}

/** What a conversation entry is known by: GitHub's id for it, the thread a thread-only entry stands for, and its page. */
interface PagedEntry {
  readonly subject: string | undefined;
  readonly threads: readonly { readonly id: string }[];
  readonly url: string;
}

/** A page of a conversation as the service answers it. */
export interface ConversationPageOf<Entry> {
  readonly conversation: readonly (Entry & { readonly id?: string })[];
  readonly earlier: number;
  readonly cursor?: string;
  readonly after?: string;
}

/** How many entries a page carries. */
const PAGE_ENTRIES = OVERVIEW_BOUNDS.MAX_ENTRIES;

/** How many entries a cursor's digest may reach, from where its page began to the newest, past which the newest page is answered whole again, so no digest grows with the conversation. */
const CURSOR_REACH = 2 * OVERVIEW_BOUNDS.MAX_ENTRIES;

/** The characters of a digest a cursor carries. */
const DIGEST_CHARACTERS = 22;

/** A cursor as it is minted: where its page began, its newest entry, and the digest of the entries from one to the other. */
const cursorSchema = Schema.fromJsonString(
  Schema.Tuple([Schema.String, Schema.String, Schema.String]),
);

const readCursor = Schema.decodeUnknownOption(cursorSchema);

/** An entry's id: GitHub's GraphQL id for it, the thread a thread-only entry stands for, or its page where GitHub named neither. */
function entryIdOf(entry: PagedEntry): string {
  return entry.subject ?? entry.threads[0]?.id ?? entry.url;
}

/** A digest of `entries` as this service reads them, which names nothing of what they say. */
function digestOf(entries: readonly PagedEntry[]): string {
  return createHash("sha256")
    .update(JSON.stringify(entries))
    .digest("base64url")
    .slice(0, DIGEST_CHARACTERS);
}

function cursorOf(from: string, after: string, digest: string): string {
  return Buffer.from(JSON.stringify([from, after, digest])).toString("base64url");
}

/** The cursor a client sent, read; none where it reads as no cursor this service minted. */
function cursorRead(cursor: string): readonly [string, string, string] | undefined {
  return Option.getOrUndefined(readCursor(Buffer.from(cursor, "base64url").toString("utf8")));
}

/**
 * The page of `entries`, oldest first, that `paging` asks, `left` counted
 * among the earlier ones beside those before it; the newest up to the
 * bound, unpaged, where it asks none, or where two entries share an id, so
 * no join by id could tell them apart.
 */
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

  // Note that an older page below an entry no longer read, such as one deleted, is answered empty, so the client reads no further back.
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
