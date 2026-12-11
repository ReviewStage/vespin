import { TOPIC } from "@repo/database/sync/notification";
import { INBOX_OLDER_READ, WORDLESS_NOTES } from "@repo/features/inbox-live";
import { INBOX_RECENT } from "@repo/features/live-wire";
import { isUuid } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import {
  accountOlderItemsKeyed,
  accountOlderItemsPage,
  accountOlderItemsPageStatements,
  type OlderItemsPast,
} from "../../inbox/inbox-store.js";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead } from "../live-read-binding.js";
import { wordlessShownTo } from "../manager-chat-rows.js";
import { itemsReaderOf, itemsWindowFor, recentClient, settledFromAdmitted } from "./inbox-items.js";
import { SCOPE_INBOX_READS } from "./scope-inbox.js";
import { inboxHoldersStatements, TASK_LIST_TABLES } from "./tasks.js";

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
  reads: [...new Set([...SCOPE_INBOX_READS, ...TASK_LIST_TABLES])],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: (params) => {
    const reader = itemsReaderOf(params);
    const keys = keysOf(params.pageKeys);
    const workspaceId = namedWorkspace(params.workspaceId);

    return {
      ...accountOlderItemsPageStatements(reader, keys, workspaceId),
      ...inboxHoldersStatements(reader.userId, accountOlderItemsKeyed(reader, keys, workspaceId)),
    };
  },
  serve: (
    { userId, before, workspaceId, [INBOX_RECENT.SETTLED_FROM]: settledFrom },
    _query,
    request,
  ) =>
    Effect.gen(function* () {
      const past = pastOf(before);
      const wordless = wordlessShownTo(request) ? WORDLESS_NOTES.SHOWN : "";

      if (Option.isNone(past)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      yield* settledFromAdmitted(settledFrom);

      if (recentClient(request) && settledFrom === "") {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const window = yield* itemsWindowFor(request, userId, settledFrom);

      const page = yield* hostedStoreOrUnavailable(
        accountOlderItemsPage(
          itemsReaderOf({ userId, ...window, wordless }),
          past.value,
          namedWorkspace(workspaceId),
        ),
      );

      return {
        ...window,
        pageKeys: encodeKeys(page.keys),
        pageNext: page.end === undefined ? "" : encodePast(page.end),
        wordless,
      };
    }),
  beside: ({ params }) => {
    const settledSince = instantParam(params.settledSince).getTime();

    return Effect.succeed(
      params.pageNext === "" ? { settledSince } : { next: params.pageNext, settledSince },
    );
  },
});
