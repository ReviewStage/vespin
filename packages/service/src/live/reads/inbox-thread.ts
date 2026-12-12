import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_THREAD_READ } from "@repo/features/inbox-live";
import { isUuid } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  inboxThreadOlderPage,
  inboxThreadStatements,
  readInboxItem,
} from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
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
  statements: ({ userId, id, pageKeys }) => inboxThreadStatements({ userId }, id, keysOf(pageKeys)),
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
