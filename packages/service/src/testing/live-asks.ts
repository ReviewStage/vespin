import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { fakeWorkspaceSeams, openTaskAgent, startTask } from "@repo/database/testing";
import { CLIENT_HEADER, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { AnyLiveRead } from "@repo/features/live-read";
import { LIVE_POLL, LIVE_USER_QUERY, type SealedLiveQueryWire } from "@repo/features/live-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  DiscordServer,
  type DiscordSettings,
  discordServerOver,
} from "../discord/discord-server.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread } from "../inbox/inbox-store.js";
import { liveProcedures } from "../live/live-procedures.js";
import { WithheldHealedAt } from "../live/live-read-binding.js";
import { SlackBot, slackBotOver } from "../slack/slack-bot.js";
import { Sync, type SyncService } from "../sync/watch.js";
import { LinearApp, linearAppService } from "../triggers/linear/linear-app-config.js";
import { SentryApp, sentryAppService } from "../triggers/sentry/sentry-app-config.js";
import { AGENT_KEY_RING } from "./agent-credentials.js";
import { noHostedEnvironment } from "./hosted-environment.js";
import { hostedAnswer } from "./hosted-route.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "./integration-connect.js";
import { posthogConfigured } from "./posthog-flags.js";

export const ORIGIN = "https://app.test";

const LIVE_INBOX = "/api/live/inbox";

export function readOf(path: string, forUser: string | undefined): URL {
  const url = new URL(path, ORIGIN);

  if (forUser !== undefined) url.searchParams.set(LIVE_USER_QUERY, forUser);

  return url;
}

const INTEGRATION_CONNECT = integrationConnectOf((provider) => ({
  ...CONNECTOR_ASKED_NOTHING,
  configured: provider !== INTEGRATION_PROVIDER.GRANOLA,
  multipleAccounts: provider === INTEGRATION_PROVIDER.NOTION,
}));

const SENTRY_HELD_SLACK_NOT = Layer.mergeAll(
  Layer.succeed(
    SentryApp,
    sentryAppService(
      {
        slug: "vespin-fixture",
        clientId: "client-fixture",
        clientSecret: Redacted.make("secret-fixture"),
      },
      [],
    ),
  ),
  Layer.succeed(SlackBot, slackBotOver(undefined)),
  Layer.succeed(LinearApp, linearAppService(undefined, ["LINEAR_APP_CLIENT_ID"])),
);

export const ask = (options: {
  readonly bearer?: string;
  readonly method?: string;
  readonly path?: string;
  readonly forUser?: string;
  readonly discord?: DiscordSettings;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      posthogConfigured,
      Layer.succeed(DiscordServer, discordServerOver(options.discord)),
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      INTEGRATION_CONNECT,
      SENTRY_HELD_SLACK_NOT,
    );

    const procedures = liveProcedures({
      resolveUserId: (incoming) => {
        const bearer = incoming.headers.get("authorization") ?? "";

        return Effect.succeed(
          bearer.startsWith("Bearer ") ? Option.some(bearer.slice(7)) : Option.none(),
        );
      },
      workspaces: yield* fakeWorkspaceSeams,
    });

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(readOf(options.path ?? LIVE_INBOX, options.forUser ?? options.bearer), {
        method: options.method ?? "GET",
        headers: options.bearer === undefined ? {} : { authorization: `Bearer ${options.bearer}` },
      }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

export const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

export const askTask = (options: {
  readonly bearer: string;
  readonly forUser?: string;
  readonly taskId?: string;
  readonly path?: string;
  readonly page?: string;
  readonly poll?: boolean;
  readonly after?: string;
  readonly sync?: string;
  readonly sql?: SqlClient.SqlClient;
  readonly hub?: SyncService;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, options.sql ?? (yield* SqlClient.SqlClient)),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      options.hub === undefined ? Layer.empty : Layer.succeed(Sync, options.hub),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(
      options.taskId === undefined ? LIVE_INBOX : (options.path ?? "/api/live/task-record"),
      options.forUser ?? options.bearer,
    );

    if (options.taskId !== undefined) url.searchParams.set("id", options.taskId);

    if (options.page !== undefined) url.searchParams.set("page", options.page);

    if (options.poll === true) url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (options.after !== undefined) url.searchParams.set(LIVE_POLL.AFTER, options.after);

    if (options.sync !== undefined) url.searchParams.set(LIVE_POLL.SYNC, options.sync);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

export const CHAPTERS_ENVIRONMENT: HostedEnvironmentValues = {
  ...noHostedEnvironment,
  providerKeyEncryptionKeys: AGENT_KEY_RING,
};

export const askHeld = (
  bearer: string,
  path: string,
  sync?: string,
  hub?: SyncService,
  paging?: {
    readonly page?: string;
    readonly build?: Readonly<Record<string, string>>;
  },
  withheldHealedAt = 0,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      hub === undefined ? Layer.empty : Layer.succeed(Sync, hub),
      Layer.succeed(WithheldHealedAt, withheldHealedAt),
      Layer.succeed(HostedEnvironment, noHostedEnvironment),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = readOf(path, bearer);
    url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    if (sync !== undefined) url.searchParams.set(LIVE_POLL.SYNC, sync);

    if (paging?.page !== undefined) url.searchParams.set(LIVE_POLL.PAGE, paging.page);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, {
        headers: {
          authorization: `Bearer ${bearer}`,
          ...(paging === undefined ? UNPAGED_BUILD : (paging.build ?? PAGED_BUILD)),
        },
      }),
    );

    const text = yield* Effect.promise(() => response.text());
    assert.equal(response.status, HOSTED_HTTP_STATUS.OK, text);
    const body: unknown = JSON.parse(text);

    return body;
  });

const UNPAGED_BUILD = {
  [CLIENT_HEADER.CLIENT]: "desktop/0.60.1",
  [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
};

const PAGED_BUILD = {
  [CLIENT_HEADER.CLIENT]: "ios/1.0",
  [CLIENT_HEADER.API_VERSION]: String(HOSTED_API_VERSION),
};

// SAFETY: a part's rows are the read's own rows, each keyed by its `id`.
export const idsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly id: string }).id).toSorted();

export const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return agent?.conversationId ?? assert.fail("no such agent");
  });

export const openItem = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Teammate invitations" });
    const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);

    const posted = yield* postInboxThread(
      { userId, taskId: task.id, agentId },
      {
        key: "review",
        title: "Review the invite flow",
        body: "It is up.",
        ask: { type: INBOX_ASK.DO, steps: [] },
      },
    );

    return Result.getOrThrow(posted).id;
  });

// SAFETY: a messages part's rows are the read's own rows, each carrying its client key.
export const clientKeysOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly clientKey: string | null }).clientKey);

// SAFETY: a messages part's rows are the read's own rows, each carrying its words.
export const textsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => (row as { readonly text: string }).text);

export const keysOf = <Key extends string>(
  part: { readonly rows?: readonly unknown[] } | undefined,
  key: Key,
) =>
  // SAFETY: a part's rows are the read's own rows, each keyed by the part's key.
  (part?.rows ?? [])
    .map((row) => String((row as Readonly<Record<Key, string | number>>)[key]))
    .toSorted();

export const askParts = (
  read: AnyLiveRead,
  bearer: string,
  path: string,
  sync: string,
  hub?: SyncService,
) =>
  Effect.map(askHeld(bearer, path, sync, hub), (body) => {
    // SAFETY: a live read's answer schema decodes its parts under `queries`, each a sealed part.
    const answer = Schema.decodeUnknownSync(read.answer)(body) as {
      readonly queries: Readonly<Record<string, SealedLiveQueryWire>>;
    };

    return answer.queries;
  });
