import type { DatabaseServices } from "@repo/database/core/query";
import {
  listEveryGitHubTokenRow,
  rewrapGitHubTokenRow,
} from "@repo/database/models/github-token-store";
import {
  type KeyRing,
  type ProviderKeyUnreadable,
  parseKeyRing,
  rewrapAgentVariable,
  rewrapCustomMcpCredential,
  rewrapGitHubToken,
  rewrapProviderKey,
  rewrapSlackBotToken,
  rewrapSlackConfigToken,
  rewrapSlackManagerSecret,
  rewrapSlackMemberToken,
  rewrapWorkspaceProviderKey,
  rewrapWorkspaceVariable,
  type SealPurposeName,
  SLACK_CONFIG_TOKEN,
  SLACK_MANAGER_SECRET,
  type SlackConfigTokenKind,
  type SlackManagerSecret,
  sealedColumnVersion,
  type WrappedDataKey,
} from "@repo/database/models/provider-key-seal";
import {
  listEveryProviderKeyRow,
  rewrapProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import {
  listEveryAgentVariable,
  listEveryCustomMcpCredential,
  listEverySlackBotToken,
  listEverySlackConfigToken,
  listEverySlackManagerSecret,
  listEverySlackMemberToken,
  listEveryWorkspaceVariable,
  rewrapAgentVariableRow,
  rewrapCustomMcpCredentialRow,
  rewrapSlackBotTokenRow,
  rewrapSlackConfigTokenRow,
  rewrapSlackManagerSecretRow,
  rewrapSlackMemberTokenRow,
  rewrapWorkspaceVariableRow,
} from "@repo/database/models/sealed-secret-rows";
import type { TaskStoreEffect, TaskStoreFailure } from "@repo/database/models/task-store";
import { Effect, type Redacted, Result } from "effect";
import { errorResponse, HOSTED_API_ERROR, HOSTED_HTTP_STATUS, jsonResponse } from "../http/http.js";
import { cronCall } from "../maintenance/cron-call.js";
import { CRON_JOB } from "../maintenance/maintenance-bounds.js";

export interface ProviderKeyRewrap {
  readonly moved: number;
  readonly current: number;
  readonly changed: number;
  readonly unreadable: number;
}

export interface ProviderKeyRewrapOptions {
  readonly request: Request;
  readonly cronSecret: Redacted.Redacted | undefined;
  readonly keys: Redacted.Redacted | undefined;
}

const SHORT_LIVED = "short-lived";

const OUTCOME = {
  MOVED: "moved",
  CURRENT: "current",
  CHANGED: "changed",
  UNREADABLE: "unreadable",
} as const satisfies Record<string, keyof ProviderKeyRewrap>;

type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

type RewrapKind = (ring: KeyRing) => TaskStoreEffect<readonly Outcome[]>;

interface SealedRows<Row, Sealed> {
  readonly list: () => TaskStoreEffect<readonly Row[]>;
  readonly versionOf: (row: Row) => number | undefined;
  readonly rewrap: (ring: KeyRing, row: Row) => Result.Result<Sealed, ProviderKeyUnreadable>;
  readonly write: (row: Row, rewrapped: Sealed) => TaskStoreEffect<boolean>;
}

function rewrapRows<Row, Sealed>(rows: SealedRows<Row, Sealed>): RewrapKind {
  return (ring) =>
    Effect.flatMap(rows.list(), (listed) =>
      Effect.forEach(listed, (row): TaskStoreEffect<Outcome> => {
        if (rows.versionOf(row) === ring.current) return Effect.succeed(OUTCOME.CURRENT);
        const rewrapped = rows.rewrap(ring, row);

        if (Result.isFailure(rewrapped)) return Effect.succeed(OUTCOME.UNREADABLE);

        return Effect.map(rows.write(row, rewrapped.success), (wrote) =>
          wrote ? OUTCOME.MOVED : OUTCOME.CHANGED,
        );
      }),
    );
}

const wrappedVersion = (row: WrappedDataKey) => row.keyVersion;

const columnVersion = (row: { readonly column: string }) => sealedColumnVersion(row.column);

const slackManagerSecret = (which: SlackManagerSecret) =>
  rewrapRows({
    list: () => listEverySlackManagerSecret(which),
    versionOf: columnVersion,
    rewrap: (ring, row) => rewrapSlackManagerSecret(ring, row, which, row.column),
    write: (row, rewrapped) => rewrapSlackManagerSecretRow(which, row, rewrapped),
  });

const slackConfigToken = (which: SlackConfigTokenKind) =>
  rewrapRows({
    list: () => listEverySlackConfigToken(which),
    versionOf: columnVersion,
    rewrap: (ring, row) => rewrapSlackConfigToken(ring, row, which, row.column),
    write: (row, rewrapped) => rewrapSlackConfigTokenRow(which, row, rewrapped),
  });

const REWRAP = {
  PROVIDER_KEY: rewrapRows({
    list: () =>
      Effect.map(listEveryProviderKeyRow(), (rows) =>
        rows.flatMap((row) => (row.userId === null ? [] : [{ ...row, userId: row.userId }])),
      ),
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapProviderKey(ring, row, row),
    write: rewrapProviderKeyRow,
  }),
  WORKSPACE_PROVIDER_KEY: rewrapRows({
    list: () =>
      Effect.map(listEveryProviderKeyRow(), (rows) => rows.filter((row) => row.userId === null)),
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapWorkspaceProviderKey(ring, row, row),
    write: rewrapProviderKeyRow,
  }),
  GITHUB_TOKEN: rewrapRows({
    list: listEveryGitHubTokenRow,
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapGitHubToken(ring, row.userId, row),
    write: rewrapGitHubTokenRow,
  }),
  MAC_LAUNCH: SHORT_LIVED,
  CHATGPT_DEVICE_LOGIN: SHORT_LIVED,
  WORKSPACE_ENVIRONMENT: rewrapRows({
    list: listEveryWorkspaceVariable,
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapWorkspaceVariable(ring, row, row),
    write: rewrapWorkspaceVariableRow,
  }),
  AGENT_ENVIRONMENT: rewrapRows({
    list: listEveryAgentVariable,
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapAgentVariable(ring, row, row),
    write: rewrapAgentVariableRow,
  }),
  SLACK_BOT_TOKEN: rewrapRows({
    list: listEverySlackBotToken,
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapSlackBotToken(ring, row, row),
    write: rewrapSlackBotTokenRow,
  }),
  CUSTOM_MCP_SERVER: rewrapRows({
    list: listEveryCustomMcpCredential,
    versionOf: wrappedVersion,
    rewrap: (ring, row) => rewrapCustomMcpCredential(ring, row, row),
    write: rewrapCustomMcpCredentialRow,
  }),
  SLACK_MANAGER_CLIENT_SECRET: slackManagerSecret(SLACK_MANAGER_SECRET.CLIENT_SECRET),
  SLACK_MANAGER_SIGNING_SECRET: slackManagerSecret(SLACK_MANAGER_SECRET.SIGNING_SECRET),
  SLACK_MANAGER_BOT_TOKEN: slackManagerSecret(SLACK_MANAGER_SECRET.BOT_TOKEN),
  SLACK_CONFIG_ACCESS_TOKEN: slackConfigToken(SLACK_CONFIG_TOKEN.ACCESS),
  SLACK_CONFIG_REFRESH_TOKEN: slackConfigToken(SLACK_CONFIG_TOKEN.REFRESH),
  SLACK_MEMBER_TOKEN: rewrapRows({
    list: listEverySlackMemberToken,
    versionOf: columnVersion,
    rewrap: (ring, row) => rewrapSlackMemberToken(ring, row, row.column),
    write: rewrapSlackMemberTokenRow,
  }),
  SANDBOX_REQUEST_ARGS: SHORT_LIVED,
  SANDBOX_REQUEST_OUTCOME: SHORT_LIVED,
  CONNECT_TOKEN: SHORT_LIVED,
} satisfies Record<SealPurposeName, RewrapKind | typeof SHORT_LIVED>;

const rewrapEverySecret = Effect.fnUntraced(function* (
  ring: KeyRing,
): Effect.fn.Return<ProviderKeyRewrap, TaskStoreFailure, DatabaseServices> {
  const counts = { moved: 0, current: 0, changed: 0, unreadable: 0 };

  for (const rewrap of Object.values(REWRAP)) {
    if (rewrap === SHORT_LIVED) continue;

    for (const outcome of yield* rewrap(ring)) counts[outcome] += 1;
  }

  return counts;
});

export const handleProviderKeyRewrap = /* @__PURE__ */ Effect.fn("web/handleProviderKeyRewrap")(
  function* (
    options: ProviderKeyRewrapOptions,
  ): Effect.fn.Return<Response, unknown, DatabaseServices> {
    const { request } = options;

    return yield* cronCall(
      request,
      "POST",
      options.cronSecret,
      CRON_JOB.PROVIDER_KEYS_REWRAP,
      Effect.gen(function* () {
        const ring = parseKeyRing(options.keys);

        if (Result.isFailure(ring)) {
          return errorResponse(
            HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
            HOSTED_API_ERROR.UNAVAILABLE,
          );
        }

        const counts = yield* rewrapEverySecret(ring.success);

        return jsonResponse(HOSTED_HTTP_STATUS.OK, { version: ring.success.current, ...counts });
      }),
    );
  },
);
