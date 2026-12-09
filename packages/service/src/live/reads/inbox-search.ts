import { liveKeysBound } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { TOPIC } from "@repo/database/sync/notification";
import {
  INBOX_SEARCH_QUERY_MAX_CHARS,
  INBOX_SEARCH_READ,
  WORDLESS_NOTES,
} from "@repo/features/inbox-live";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { findInboxSearchHits, inboxSearchStatements } from "../../inbox/inbox-store.js";
import { bindLiveRead } from "../live-read-binding.js";
import { wordlessShownTo } from "../manager-chat-rows.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";
import { inboxHoldersStatements, TASK_LIST_TABLES } from "./tasks.js";

const FoundSchema = Schema.fromJsonString(Schema.Array(Schema.String));

export const inboxSearchRead = bindLiveRead(INBOX_SEARCH_READ, {
  reads: [...SCOPE_INBOX_READS, ...TASK_LIST_TABLES],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId, found, wordless }) => {
    const ids = Option.getOrElse(Schema.decodeUnknownOption(FoundSchema)(found), () => []);

    const items = queryBuilder
      .select({ id: inboxItem.id })
      .from(inboxItem)
      .where(liveKeysBound(inboxItem.id, ids));

    return {
      ...inboxSearchStatements({ userId, wordless: wordless === WORDLESS_NOTES.SHOWN }, ids),
      ...inboxHoldersStatements(userId, items.getSQL()),
    };
  },
  serve: Effect.fnUntraced(function* ({ userId, query }, _query, request) {
    if (query.length > INBOX_SEARCH_QUERY_MAX_CHARS) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const found = yield* hostedStoreOrUnavailable(findInboxSearchHits(userId, query));

    return {
      found: Schema.encodeSync(FoundSchema)(found),
      wordless: wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "",
    };
  }),
});
