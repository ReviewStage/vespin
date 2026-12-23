import { liveKeysBound } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_SEARCH_QUERY_MAX_CHARS, INBOX_SEARCH_READ } from "@repo/features/inbox-live";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { findInboxSearchHits, inboxSearchStatements } from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";
import { inboxHoldersStatements, TASK_LIST_TABLES } from "./task-list-statements.js";

const FoundSchema = Schema.fromJsonString(Schema.Array(Schema.String));

export const inboxSearchRead = bindLiveRead(INBOX_SEARCH_READ, {
  reads: [...SCOPE_INBOX_READS, ...TASK_LIST_TABLES],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, found }) => {
    const ids = Option.getOrElse(Schema.decodeUnknownOption(FoundSchema)(found), () => []);

    const items = queryBuilder
      .select({ id: inboxItem.id })
      .from(inboxItem)
      .where(liveKeysBound(inboxItem.id, ids));

    return {
      ...inboxSearchStatements({ userId }, ids),
      ...inboxHoldersStatements(userId, items.getSQL()),
    };
  },
  serve: Effect.fnUntraced(function* ({ userId, query }) {
    if (query.length > INBOX_SEARCH_QUERY_MAX_CHARS) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const found = yield* hostedStoreOrUnavailable(findInboxSearchHits(userId, query));

    return { found: Schema.encodeSync(FoundSchema)(found) };
  }),
});
