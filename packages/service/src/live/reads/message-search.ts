import { queryBuilder } from "@repo/database/core/query";
import { searchMessages } from "@repo/database/models/message-search";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  inboxItemSync,
  inboxMessageSync,
  managerEveryoneSync,
  managerMemberSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import type { InboxLineKind } from "@repo/features/inbox-list-model";
import type { ManagerChatAuthor } from "@repo/features/manager-chat-live";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MESSAGE_SEARCH_READ,
  type MessageSearchContext,
  type MessageSearchField,
  type MessageSearchKind,
  messageSearchHitSchema,
} from "@repo/features/message-search-live";
import {
  MESSAGE_SEARCH_SORT,
  messageSearchFiltersSchema,
  messageSearchSortSchema,
  messageSearchWords,
  searchesMessageText,
} from "@repo/features/message-search-query";
import type { TaskStatus } from "@repo/features/task-wire";
import { sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const FoundSchema = Schema.fromJsonString(Schema.Array(messageSearchHitSchema));

const decodeFilters = Schema.decodeUnknownOption(
  Schema.fromJsonString(messageSearchFiltersSchema),
  {
    onExcessProperty: "error",
  },
);

const decodeSort = Schema.decodeUnknownOption(messageSearchSortSchema);

const HIT_COLUMNS = sql.raw(
  `hit(rank int, kind text, field text, id text, "placeId" text, "placeName" text, "workspaceId" text, "agentId" text, "chatId" text, "threadRoot" text, "itemId" text, "taskId" text, "taskNumber" int, "authorKind" text, "authorUserId" text, "authorName" text, at float8, snippet text, marks jsonb, context jsonb, "agentModel" text, "agentFace" jsonb, "taskStatus" text, "itemKind" text)`,
);

function column<Value>(name: string) {
  return sql<Value>`hit.${sql.identifier(name)}`;
}

export const messageSearchRead = bindLiveRead(MESSAGE_SEARCH_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [
    inboxMessageSync,
    inboxItemSync,
    taskSync,
    agentSync,
    memberSync,
    managerEveryoneSync,
    managerMemberSync,
  ],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ found }) => ({
    hits: liveRowsStatement(
      MESSAGE_SEARCH_READ.parts.hits,
      {
        columns: {
          rank: column<number>("rank"),
          kind: column<MessageSearchKind | null>("kind"),
          field: column<MessageSearchField>("field"),
          id: column<string>("id"),
          placeId: column<string>("placeId"),
          placeName: column<string>("placeName"),
          workspaceId: column<string>("workspaceId"),
          agentId: column<string | null>("agentId"),
          chatId: column<string | null>("chatId"),
          threadRoot: column<string | null>("threadRoot"),
          itemId: column<string | null>("itemId"),
          taskId: column<string | null>("taskId"),
          taskNumber: column<number | null>("taskNumber"),
          authorKind: column<ManagerChatAuthor | null>("authorKind"),
          authorUserId: column<string | null>("authorUserId"),
          authorName: column<string | null>("authorName"),
          at: column<number>("at"),
          snippet: column<string>("snippet"),
          marks: column<ReadonlyArray<readonly [number, number]>>("marks"),
          context: column<MessageSearchContext | null>("context"),
          agentModel: column<string | null>("agentModel"),
          agentFace: column<ManagerFace | null>("agentFace"),
          taskStatus: column<TaskStatus | null>("taskStatus"),
          itemKind: column<InboxLineKind | null>("itemKind"),
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(sql`jsonb_to_recordset(${found === "" ? "[]" : found}::jsonb) as ${HIT_COLUMNS}`),
    ),
  }),
  serve: Effect.fnUntraced(function* ({ userId, query, filters, sort, workspaceId }) {
    const scope = filters === "" ? Option.some({}) : decodeFilters(filters);
    const order = sort === "" ? Option.some(MESSAGE_SEARCH_SORT.BEST) : decodeSort(sort);

    if (Option.isNone(scope) || Option.isNone(order)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const hits = yield* hostedStoreOrUnavailable(
      searchMessages({
        userId,
        workspaceId: workspaceId === "" ? undefined : workspaceId,
        words: searchesMessageText(query) ? messageSearchWords(query) : undefined,
        filters: scope.value,
        sort: order.value,
      }),
    );

    return { found: Schema.encodeSync(FoundSchema)(hits) };
  }),
});
