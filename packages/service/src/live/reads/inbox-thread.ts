import { memberDb } from "@repo/database/core/scoped-db";
import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_THREAD_READ } from "@repo/features/inbox-live";
import { isUuid } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { inboxThreadOlderPage, inboxThreadStatements } from "../../inbox/inbox-store.js";
import { inboxMarkTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { INBOX_THREAD_TABLES } from "./scope-inbox.js";

const OLDER = "1";

const PageKeys = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeKeys = Schema.decodeUnknownOption(PageKeys);

const encodeKeys = Schema.encodeSync(PageKeys);

function keysOf(pageKeys: string): readonly string[] | undefined {
  return pageKeys === "" ? undefined : Option.getOrElse(decodeKeys(pageKeys), () => []);
}

export const inboxThreadRead = bindLiveRead(INBOX_THREAD_READ, {
  scope: { of: LIVE_SCOPE.ITEMS, foldsReach: true, within: { of: LIVE_SCOPE.ITEM, id: "id" } },
  reads: INBOX_THREAD_TABLES,
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId], ...inboxMarkTopics(userId)],
  statements: ({ userId, id, pageKeys }, reached) =>
    inboxThreadStatements({ userId }, id, keysOf(pageKeys), reached),
  serve: ({ userId, id, before }) =>
    Effect.gen(function* () {
      if (before === "") return { pageKeys: "", pageOlder: "" };

      if (!isUuid(before)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      const page = yield* hostedStoreOrUnavailable(
        inboxThreadOlderPage(yield* memberDb(userId), id, before),
      );

      return { pageKeys: encodeKeys(page.keys), pageOlder: page.older ? OLDER : "" };
    }),
  beside: ({ params }) =>
    Effect.succeed(params.before === "" ? {} : { older: params.pageOlder === OLDER }),
});
