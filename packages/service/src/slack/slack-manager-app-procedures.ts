import type { Agent } from "@repo/database/models/agent-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { workspaceSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  renameSlackManagerApp,
  type SlackManagerApp,
  slackManagerAppOfAgent,
  slackManagerAppStandings,
} from "@repo/database/models/slack-manager-app-store";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppCreateAnswer,
  type SlackManagerAppFailure,
  type SlackManagerAppInstallUrlAnswer,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRenameAnswer,
  slackHandleClashingChannel,
  slackManagerAppUrl,
} from "@repo/features/slack-manager-app-wire";
import { Data, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import { listMembers } from "../accounts/workspace-members.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing, keyRingMiddleware } from "../orpc/base.js";
import { SlackBot } from "./slack-bot.js";
import { SLACK_CONFIG_TOKEN_UNUSABLE, usableConfigToken } from "./slack-config-token.js";
import { setManagerAppIcon } from "./slack-manager-app-icon.js";
import { slackManagerAuthorizeUrl } from "./slack-manager-app-install.js";
import {
  type SlackManagerAppManifest,
  slackManagerAppManifest,
  slackManagerDefaultHandle,
  slackManagerFallbackHandle,
  slackManagerShownHandle,
  slackManagerTitle,
} from "./slack-manager-app-manifest.js";
import {
  type ReachedManagerApp,
  readManagerApp,
  workspaceManager,
} from "./slack-manager-app-reach.js";

const SLACK_MANIFEST_CREATE_URL = "https://slack.com/api/apps.manifest.create";

const SLACK_MANIFEST_UPDATE_URL = "https://slack.com/api/apps.manifest.update";

const MANIFEST_CALL_DEADLINE = Duration.seconds(10);

const CHANNEL_NAMES_DEADLINE = Duration.seconds(3);

const AnswerSchema = Schema.Struct({ ok: Schema.Boolean });

const REFUSAL_DETAIL_CHARS = 500;

const RefusalSchema = Schema.Struct({
  error: Schema.optionalKey(Schema.String),
  errors: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        message: Schema.optionalKey(Schema.String),
        pointer: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  response_metadata: Schema.optionalKey(
    Schema.Struct({ messages: Schema.optionalKey(Schema.Array(Schema.String)) }),
  ),
});

const CreatedSchema = Schema.Struct({
  app_id: Schema.String,
  credentials: Schema.Struct({
    client_id: Schema.String,
    client_secret: Schema.String,
    signing_secret: Schema.String,
  }),
});

const TOKEN_FAILURE = {
  [SLACK_CONFIG_TOKEN_UNUSABLE.MISSING]: SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING,
  [SLACK_CONFIG_TOKEN_UNUSABLE.REFUSED]: SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
  [SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED]: SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED,
} as const;

class SlackManagerAppRefused extends Data.TaggedError("SlackManagerAppRefused")<{
  readonly failure: SlackManagerAppFailure;
  readonly detail: string | undefined;
}> {}

interface CreatedApp {
  readonly appId: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly signingSecret: Redacted.Redacted<string>;
}

export interface SlackManagerAppProcedureSeams {
  resolveUserId: UserIdResolver;
}

function refusalDetail(refusal: typeof RefusalSchema.Type): string | undefined {
  const { error, errors = [], response_metadata } = refusal;

  const reasons = [
    ...(response_metadata?.messages ?? []),
    ...errors.map(({ message, pointer }) => [pointer, message].filter(Boolean).join(" ")),
  ].filter((reason) => reason.length > 0);

  const detail = [error, reasons.join("; ")].filter(Boolean).join(": ");

  return detail.length > 0 ? detail.slice(0, REFUSAL_DETAIL_CHARS) : undefined;
}

function refused(failure: SlackManagerAppFailure) {
  return () => new SlackManagerAppRefused({ failure, detail: undefined });
}

function failedFields(failure: SlackManagerAppFailure, detail: string | undefined) {
  return detail === undefined ? { failure } : { failure, detail };
}

function pickedHandle(handle: string | undefined): string | null {
  return handle?.trim() || null;
}

function answerOf(app: Pick<SlackManagerApp, "appId" | "state">): SlackManagerAppCreateAnswer {
  return { app: { appId: app.appId, state: app.state } };
}

function manifestCall(
  url: string,
  token: Redacted.Redacted<string>,
  params: Readonly<Record<string, string>>,
): Effect.Effect<unknown, SlackManagerAppRefused, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(url).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bearerToken(Redacted.value(token)),
    HttpClientRequest.bodyUrlParams(params),
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const body = yield* client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
        Effect.scoped,
        Effect.timeout(MANIFEST_CALL_DEADLINE),
        Effect.mapError(refused(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
      );

    const said = yield* Schema.decodeUnknownEffect(AnswerSchema)(body).pipe(
      Effect.mapError(refused(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
    );

    if (said.ok) return body;

    const detail = Option.match(Schema.decodeUnknownOption(RefusalSchema)(body), {
      onNone: () => undefined,
      onSome: refusalDetail,
    });

    yield* Effect.logWarning("Slack refused a Manager's app manifest", { url, detail });

    return yield* Effect.fail(
      new SlackManagerAppRefused({ failure: SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED, detail }),
    );
  });
}

function createFromManifest(
  token: Redacted.Redacted<string>,
  manifest: SlackManagerAppManifest,
): Effect.Effect<CreatedApp, SlackManagerAppRefused, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const body = yield* manifestCall(SLACK_MANIFEST_CREATE_URL, token, {
      manifest: JSON.stringify(manifest),
    });

    const created = yield* Schema.decodeUnknownEffect(CreatedSchema)(body).pipe(
      Effect.mapError(refused(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
    );

    return {
      appId: created.app_id,
      clientId: created.credentials.client_id,
      clientSecret: Redacted.make(created.credentials.client_secret),
      signingSecret: Redacted.make(created.credentials.signing_secret),
    };
  });
}

const managerNaming = Effect.fn("web/slackManagerNaming")(function* (agent: Agent) {
  const members = yield* hostedStoreOrUnavailable(listMembers(agent.organizationId));

  return {
    title: slackManagerTitle(agent, members),
    memberNames: members.map((member) => member.name),
  };
});

const managerManifest = Effect.fn("web/slackManagerManifest")(function* (
  agent: Agent,
  handle: string | null,
  origin: string,
) {
  const naming = yield* managerNaming(agent);

  return slackManagerAppManifest({ agentId: agent.id, ...naming, handle, origin });
});

const memberConfigToken = Effect.fn("web/slackManagerConfigToken")(function* (
  ring: KeyRing,
  organizationId: string,
  userId: string,
) {
  const token = yield* hostedStoreOrUnavailable(
    usableConfigToken(ring, organizationId, userId).pipe(
      Effect.map(Result.succeed),
      Effect.catchTag("SlackConfigTokenUnusable", (unusable) =>
        Effect.succeed(Result.fail(unusable)),
      ),
    ),
  );

  if (Result.isFailure(token)) {
    return yield* Effect.fail(refused(TOKEN_FAILURE[token.failure.reason])());
  }

  return token.success;
});

const workspaceChannelNames = Effect.fn("web/slackManagerChannelNames")(function* (
  organizationId: string,
) {
  const bot = yield* (yield* SlackBot).forWorkspace(organizationId);

  const listed = yield* bot.channels.pipe(
    Effect.timeoutOption(CHANNEL_NAMES_DEADLINE),
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning(
          "A Manager's Slack app is drawn without the channels Slack did not list",
          {
            failure: failure.message,
          },
        ),
        Option.none(),
      ),
    ),
  );

  return Option.match(Option.flatten(listed), {
    onNone: () => undefined,
    onSome: (channels) => channels.filter((channel) => !channel.private).map(({ name }) => name),
  });
});

const syncManagerSlackApp = Effect.fn("web/syncManagerSlackApp")(function* (
  ring: KeyRing,
  userId: string,
  reached: ReachedManagerApp,
  origin: string,
) {
  const { agent, app } = reached;
  const { createdByUserId } = app;
  const actingToken = memberConfigToken(ring, agent.organizationId, userId);

  const creatorStillMember =
    createdByUserId !== null &&
    createdByUserId !== userId &&
    (yield* hostedStoreOrUnavailable(isWorkspaceMember(createdByUserId, agent.organizationId)));

  const token = yield* creatorStillMember
    ? memberConfigToken(ring, agent.organizationId, createdByUserId).pipe(
        Effect.catchTag("SlackManagerAppRefused", () => actingToken),
      )
    : actingToken;

  const manifest = yield* managerManifest(agent, app.handle, origin);

  yield* manifestCall(SLACK_MANIFEST_UPDATE_URL, token, {
    app_id: app.appId,
    manifest: JSON.stringify(manifest),
  });

  if (agent.face) yield* setManagerAppIcon(token, app.appId, origin, agent.face);
});

const createManagerSlackApp = Effect.fn("web/createManagerSlackApp")(function* (
  ring: KeyRing,
  userId: string,
  agent: Agent,
  handle: string | null,
  origin: string,
) {
  const organizationId = agent.organizationId;

  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(organizationId));

  if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const naming = yield* managerNaming(agent);
  const token = yield* memberConfigToken(ring, organizationId, userId);
  const fallback = slackManagerFallbackHandle(naming.title);
  const channelNames = handle === null ? yield* workspaceChannelNames(organizationId) : undefined;

  const named =
    handle ?? slackManagerDefaultHandle(naming.title, naming.memberNames, channelNames ?? []);

  const createNamed = (picked: string) =>
    createFromManifest(
      token,
      slackManagerAppManifest({ agentId: agent.id, ...naming, handle: picked, origin }),
    ).pipe(Effect.map((app) => ({ app, handle: picked })));

  const created = yield* createNamed(named).pipe(
    Effect.catchIf(
      ({ failure }) =>
        handle === null &&
        named !== fallback &&
        failure === SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED,
      () => createNamed(fallback),
    ),
  );

  yield* hostedStoreOrUnavailable(
    createSlackManagerApp(ring, {
      organizationId,
      agentId: agent.id,
      appId: created.app.appId,
      teamId: installation.value.teamId,
      clientId: created.app.clientId,
      clientSecret: created.app.clientSecret,
      signingSecret: created.app.signingSecret,
      createdByUserId: userId,
      handle: created.handle,
    }),
  );

  if (agent.face) yield* setManagerAppIcon(token, created.app.appId, origin, agent.face);

  const stored = yield* hostedStoreOrUnavailable(
    slackManagerAppOfAgent(ring, organizationId, agent.id),
  );

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return stored.value;
});

export const pushedManagerSlackApp = Effect.fn("web/pushedManagerSlackApp")(
  function* (userId: string, agent: Agent, origin: string) {
    const ring = yield* hostedKeyRing;
    const app = yield* slackManagerAppOfAgent(ring, agent.organizationId, agent.id);

    if (Option.isNone(app)) return;

    yield* syncManagerSlackApp(ring, userId, { agent, app: app.value }, origin);
  },
  Effect.catch((failure) =>
    Effect.logWarning("A Manager's change could not be pushed to its Slack app", failure),
  ),
);

export function slackManagerAppProcedures(seams: SlackManagerAppProcedureSeams) {
  const held = hosted.slackManagerApp
    .use(accountMiddleware(seams.resolveUserId))
    .use(keyRingMiddleware);

  return {
    list: held.list.effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);

      const standings = yield* hostedStoreOrUnavailable(
        slackManagerAppStandings(context.userId, organizationId),
      );

      const unmade = standings.some(({ state }) => state === null);
      const unnamed = standings.some(({ state, handle }) => state !== null && handle === null);
      const named = unmade || unnamed;
      const members = named ? yield* hostedStoreOrUnavailable(listMembers(organizationId)) : [];
      const memberNames = members.map((member) => member.name);
      const channelNames = unmade ? yield* workspaceChannelNames(organizationId) : undefined;

      const managers = standings.map((standing) => {
        const { agentId, title, state, appId, teamId } = standing;

        if (state !== null) {
          const handle = slackManagerShownHandle(
            standing.handle,
            slackManagerTitle(standing, members),
            memberNames,
          );

          const installed = state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED;

          return installed && appId !== null && teamId !== null
            ? { agentId, title, state, handle, slackUrl: slackManagerAppUrl(appId, teamId) }
            : { agentId, title, state, handle };
        }

        return {
          agentId,
          title,
          state: SLACK_MANAGER_APP_ROW_STATE.NONE,
          defaultHandle: slackManagerDefaultHandle(
            slackManagerTitle(standing, members),
            memberNames,
            channelNames ?? [],
          ),
        };
      });

      return (
        channelNames === undefined ? { managers } : { managers, channelNames }
      ) satisfies SlackManagerAppListAnswer;
    }),
    create: held.create.effect(function* ({ context, input }) {
      const agent = yield* workspaceManager(context.userId, input.workspaceId, input.agentId);

      const existing = yield* hostedStoreOrUnavailable(
        slackManagerAppOfAgent(context.ring, agent.organizationId, agent.id),
      );

      if (Option.isSome(existing)) return answerOf(existing.value);
      const { origin } = new URL(context.request.url);
      const handle = pickedHandle(input.handle);

      return yield* createManagerSlackApp(context.ring, context.userId, agent, handle, origin).pipe(
        Effect.map(answerOf),
        Effect.catchTag("SlackManagerAppRefused", ({ failure, detail }) =>
          Effect.succeed({ app: null, ...failedFields(failure, detail) }),
        ),
      );
    }),
    rename: held.rename.effect(function* ({ context, input }) {
      const { ring, userId } = context;
      const { origin } = new URL(context.request.url);
      const installer = { userId, organizationId: input.workspaceId, agentId: input.agentId };
      const reached = yield* readManagerApp(ring, installer);

      if (Option.isNone(reached)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { agent, app } = reached.value;
      const handle = input.handle;

      if (handle === app.handle) return { handle } satisfies SlackManagerAppRenameAnswer;
      const channelNames = yield* workspaceChannelNames(agent.organizationId);
      const clashingChannel = slackHandleClashingChannel(handle, channelNames ?? []);

      if (clashingChannel !== undefined) {
        return { handle: null, clashingChannel } satisfies SlackManagerAppRenameAnswer;
      }

      const renamed = { agent, app: { ...app, handle } };

      return yield* syncManagerSlackApp(ring, userId, renamed, origin).pipe(
        Effect.andThen(() =>
          hostedStoreOrUnavailable(
            renameSlackManagerApp(
              { organizationId: agent.organizationId, agentId: agent.id, appId: app.appId },
              handle,
            ),
          ),
        ),
        Effect.flatMap((stored) =>
          stored
            ? Effect.succeed({ handle } satisfies SlackManagerAppRenameAnswer)
            : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
        ),
        Effect.catchTag("SlackManagerAppRefused", ({ failure, detail }) =>
          Effect.succeed({ handle: null, ...failedFields(failure, detail) }),
        ),
      );
    }),
    installUrl: held.installUrl.effect(function* ({ context, input }) {
      const { ring, userId } = context;
      const { origin } = new URL(context.request.url);
      const installer = { userId, organizationId: input.workspaceId, agentId: input.agentId };
      const reached = yield* readManagerApp(ring, installer);

      const app = Option.match(reached, {
        onSome: (found) =>
          syncManagerSlackApp(ring, userId, found, origin).pipe(Effect.as(found.app)),
        onNone: () =>
          workspaceManager(userId, input.workspaceId, input.agentId).pipe(
            Effect.flatMap((agent) =>
              createManagerSlackApp(ring, userId, agent, pickedHandle(input.handle), origin),
            ),
          ),
      });

      return yield* app.pipe(
        Effect.flatMap((made) => slackManagerAuthorizeUrl(userId, made, origin)),
        Effect.map((url): SlackManagerAppInstallUrlAnswer => ({ url })),
        Effect.catchTag("SlackManagerAppRefused", ({ failure, detail }) =>
          Effect.succeed({ url: null, ...failedFields(failure, detail) }),
        ),
      );
    }),
  };
}
