/**
 * inbox-thread.ts -- one inbox thread's messages bound (`INBOX_THREAD_READ`): the newest the items read carries of it, or the page older than one of them, each with its files and its item.
 *
 * Its statements are the inbox store's own (`inboxThreadStatements`), so a
 * page answers each message in the rows the items read does
 * (`./inbox-items.ts`), on the same rule of who reads it.
 */

import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_THREAD_READ } from "@repo/features/inbox-live";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  inboxThreadOlderPage,
  inboxThreadStatements,
  readInboxItem,
} from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";

/** The served param saying older messages stand below the page: set where they do; empty otherwise. */
const OLDER = "1";

const isUuid = Schema.is(Schema.String.check(Schema.isUUID()));

/** The page's messages' ids as the service binds them, JSON text (`pageKeys`). */
const PageKeys = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeKeys = Schema.decodeUnknownOption(PageKeys);

const encodeKeys = Schema.encodeSync(PageKeys);

/** The page's messages' ids, as `serve` bound them; none where it read the thread's newest, which binds them empty. */
function keysOf(pageKeys: string): readonly string[] | undefined {
  return pageKeys === "" ? undefined : Option.getOrElse(decodeKeys(pageKeys), () => []);
}

/**
 * One inbox thread's messages, for a reader that lays them over the thread
 * it holds: the newest the items read carries where it names no `before`,
 * or else the page older than that message, found once as the params are
 * bound, so every part reads the page by its messages' ids, each still on
 * its own rule of who reads it. It is read once and never followed, so it
 * wakes on the account's topic as the items read does. An item the account
 * may not read is refused as not found, and a `before` of no message's
 * shape as invalid.
 */
export const inboxThreadRead = bindLiveRead(INBOX_THREAD_READ, {
  reads: SCOPE_INBOX_READS,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, id, pageKeys }) => inboxThreadStatements(userId, id, keysOf(pageKeys)),
  admit: ({ userId, id }) =>
    isUuid(id)
      ? Effect.flatMap(hostedStoreOrUnavailable(readInboxItem(userId, id)), (item) =>
          Option.isNone(item) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
        )
      : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  serve: ({ userId, id, before }) =>
    Effect.gen(function* () {
      if (before === "") return { pageKeys: "", pageOlder: "" };

      if (!isUuid(before)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      const page = yield* hostedStoreOrUnavailable(inboxThreadOlderPage(userId, id, before));

      return { pageKeys: encodeKeys(page.keys), pageOlder: page.older ? OLDER : "" };
    }),
  beside: ({ params }) =>
    Effect.succeed(params.before === "" ? {} : { older: params.pageOlder === OLDER }),
});
