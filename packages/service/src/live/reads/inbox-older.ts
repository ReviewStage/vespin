import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_OLDER_READ } from "@repo/features/inbox-live";
import { INBOX_RECENT } from "@repo/features/live-wire";
import { isUuid, Viewer } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  accountOlderItemsKeyed,
  accountOlderItemsPage,
  accountOlderItemsPageStatements,
  type OlderItemsPast,
} from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import { inboxMarkTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { itemsReaderOf, settledFromAdmitted } from "./inbox-items.js";
import { INBOX_THREAD_TABLES } from "./scope-inbox.js";
import { inboxHoldersStatements, TASK_LIST_READS } from "./task-list-statements.js";

const PastWord = Schema.StringFromBase64Url.pipe(
  Schema.decodeTo(
    Schema.fromJsonString(
      Schema.Struct({
        updatedAt: Schema.String,
        id: Schema.String.check(Schema.makeFilter(isUuid)),
      }),
    ),
  ),
);

const decodePast = Schema.decodeUnknownOption(PastWord);

const encodePast = Schema.encodeSync(PastWord);

function pastOf(before: string): Option.Option<OlderItemsPast | undefined> {
  return before === "" ? Option.some(undefined) : decodePast(before);
}

const PageKeys = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeKeysOption = Schema.decodeUnknownOption(PageKeys);

function keysOf(pageKeys: string): readonly string[] {
  return Option.getOrElse(decodeKeysOption(pageKeys), () => []);
}

const encodeKeys = Schema.encodeSync(PageKeys);

function namedWorkspace(workspaceId: string | undefined): string | undefined {
  return workspaceId === undefined || workspaceId === "" ? undefined : workspaceId;
}

export const inboxOlderRead = bindLiveRead(INBOX_OLDER_READ, {
  scope: { of: LIVE_SCOPE.ITEMS, foldsReach: true },
  reads: [...INBOX_THREAD_TABLES, ...TASK_LIST_READS],
  topics: ({ userId }) => [
    [TOPIC.ACCOUNT, userId],
    [TOPIC.ACCOUNT_TASK_READ, userId],
    ...inboxMarkTopics(userId),
  ],
  statements: (params, reached) => {
    const reader = itemsReaderOf(params, reached);
    const keys = keysOf(params.pageKeys);
    const workspaceId = namedWorkspace(params.workspaceId);

    return {
      ...accountOlderItemsPageStatements(reader, keys, workspaceId),
      ...inboxHoldersStatements(reader.userId, accountOlderItemsKeyed(reader, keys, workspaceId)),
    };
  },
  serve: ({ userId, before, workspaceId, [INBOX_RECENT.SETTLED_FROM]: settledFrom }) =>
    Effect.gen(function* () {
      const past = pastOf(before);

      if (Option.isNone(past)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      if (settledFrom === "") return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      yield* settledFromAdmitted(settledFrom);

      const reached = LIVE_SCOPE.ITEMS.reached(Viewer.cases.Member.make({ userId }));

      const page = yield* hostedStoreOrUnavailable(
        accountOlderItemsPage(
          itemsReaderOf({ userId, settledSince: settledFrom }, reached),
          past.value,
          namedWorkspace(workspaceId),
        ),
      );

      return {
        settledSince: settledFrom,
        pageKeys: encodeKeys(page.keys),
        pageNext: page.end === undefined ? "" : encodePast(page.end),
      };
    }),
  beside: ({ params }) => {
    const settledSince = instantParam(params.settledSince).getTime();

    return Effect.succeed(
      params.pageNext === "" ? { settledSince } : { next: params.pageNext, settledSince },
    );
  },
});
