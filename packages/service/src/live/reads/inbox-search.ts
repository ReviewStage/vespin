import { liveKeysBound } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { inboxItem } from "@repo/database/schemas/inbox";
import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_SEARCH_QUERY_MAX_CHARS, INBOX_SEARCH_READ } from "@repo/features/inbox-live";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { findInboxSearchHits, inboxSearchStatements } from "../../inbox/inbox-store.js";
import { inboxMarkTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { INBOX_THREAD_TABLES } from "./scope-inbox.js";
import { inboxHoldersStatements, TASK_LIST_READS } from "./task-list-statements.js";

const FoundSchema = Schema.fromJsonString(Schema.Array(Schema.String));

export const inboxSearchRead = bindLiveRead(INBOX_SEARCH_READ, {
  scope: { of: LIVE_SCOPE.ITEMS, foldsReach: true },
  reads: [...INBOX_THREAD_TABLES, ...TASK_LIST_READS],
  topics: ({ userId }) => [
    [TOPIC.ACCOUNT, userId],
    [TOPIC.ACCOUNT_TASK_READ, userId],
    ...inboxMarkTopics(userId),
  ],
  statements: ({ userId, found }, reached) => {
    const ids = Option.getOrElse(Schema.decodeUnknownOption(FoundSchema)(found), () => []);

    const items = queryBuilder
      .select({ id: inboxItem.id })
      .from(inboxItem)
      .where(liveKeysBound(inboxItem.id, ids));

    return {
      ...inboxSearchStatements({ userId }, ids, reached),
      ...inboxHoldersStatements(userId, items.getSQL()),
    };
  },
  serve: Effect.fnUntraced(function* ({ userId, query }) {
    if (query.length > INBOX_SEARCH_QUERY_MAX_CHARS) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const found = yield* hostedStoreOrUnavailable(
      findInboxSearchHits(yield* memberDb(userId), query),
    );

    return { found: Schema.encodeSync(FoundSchema)(found) };
  }),
});
