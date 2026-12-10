import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_THREAD_READ, WORDLESS_NOTES } from "@repo/features/inbox-live";
import { isUuid } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  inboxThreadOlderPage,
  inboxThreadStatements,
  readInboxItem,
} from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { wordlessShownTo } from "../manager-chat-rows.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";

const OLDER = "1";

const PageKeys = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeKeys = Schema.decodeUnknownOption(PageKeys);

const encodeKeys = Schema.encodeSync(PageKeys);

function keysOf(pageKeys: string): readonly string[] | undefined {
  return pageKeys === "" ? undefined : Option.getOrElse(decodeKeys(pageKeys), () => []);
}

export const inboxThreadRead = bindLiveRead(INBOX_THREAD_READ, {
  reads: SCOPE_INBOX_READS,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, id, pageKeys, wordless }) =>
    inboxThreadStatements(
      { userId, wordless: wordless === WORDLESS_NOTES.SHOWN },
      id,
      keysOf(pageKeys),
    ),
  admit: ({ userId, id }) =>
    isUuid(id)
      ? Effect.flatMap(hostedStoreOrUnavailable(readInboxItem(userId, id)), (item) =>
          Option.isNone(item) ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void,
        )
      : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
  serve: ({ userId, id, before }, _query, request) =>
    Effect.gen(function* () {
      const wordless = wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "";

      if (before === "") return { pageKeys: "", pageOlder: "", wordless };

      if (!isUuid(before)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      const page = yield* hostedStoreOrUnavailable(inboxThreadOlderPage(userId, id, before));

      return { pageKeys: encodeKeys(page.keys), pageOlder: page.older ? OLDER : "", wordless };
    }),
  beside: ({ params }) =>
    Effect.succeed(params.before === "" ? {} : { older: params.pageOlder === OLDER }),
});
