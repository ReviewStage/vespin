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
import { hostedOperations } from "@repo/features/contract";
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
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Data, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { workspaceAs } from "../accounts/workspace-access.js";
import { listMembers } from "../accounts/workspace-members.js";
import { agentLink } from "../agents/written-mentions.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { SlackBot } from "./slack-bot.js";
import { SLACK_CONFIG_TOKEN_UNUSABLE, usableConfigToken } from "./slack-config-token.js";
import { setManagerAppIcon } from "./slack-manager-app-icon.js";
import { slackManagerAuthorizeUrl } from "./slack-manager-app-install.js";
import {
  type SlackManagerAppManifest,
  slackManagerAppManifest,
  slackManagerDefaultHandle,
  slackManagerShownHandle,
  slackManagerTitle,
} from "./slack-manager-app-manifest.js";
import {
  type ReachedManagerApp,
  readManagerApp,
  workspaceManager,
} from "./slack-manager-app-reach.js";
import {
  SLACK_CALL_AUTH,
  SLACK_CALL_DEADLINE,
  SLACK_CALL_OUTCOME,
  SLACK_METHOD,
  type SlackCallFailure,
  slackCallReading,
} from "./slack-web-api.js";

const CHANNEL_NAMES_DEADLINE = Duration.seconds(3);

const REFUSAL_DETAIL_CHARS = 500;

const NAME_POINTERS = ["/display_information/name", "/features/bot_user/display_name"] as const;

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

function refusalDetail({ code, reasons = [] }: SlackCallFailure): string | undefined {
  const detail = [code, reasons.join("; ")].filter(Boolean).join(": ");

  return detail.length > 0 ? detail.slice(0, REFUSAL_DETAIL_CHARS) : undefined;
}

function namesRefused({ reasons = [] }: SlackCallFailure): boolean {
  return reasons.some((reason) => NAME_POINTERS.some((pointer) => reason.includes(pointer)));
}

function refused(failure: SlackManagerAppFailure) {
  return () => new SlackManagerAppRefused({ failure });
}

function pickedHandle(handle: string | undefined): string | null {
  return handle?.trim() || null;
}

function answerOf(app: Pick<SlackManagerApp, "appId" | "state">): SlackManagerAppCreateAnswer {
  return { app: { appId: app.appId, state: app.state } };
}

type ManifestMethod =
  | typeof SLACK_METHOD.APPS_MANIFEST_CREATE
  | typeof SLACK_METHOD.APPS_MANIFEST_UPDATE;

const appRefusalOf = Effect.fnUntraced(function* (failure: SlackCallFailure) {
  if (failure.outcome !== SLACK_CALL_OUTCOME.REFUSED) {
    return refused(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)();
  }

  yield* Effect.logWarning("Slack refused a Manager's app manifest", {
    method: failure.method,
    detail: refusalDetail(failure),
  });

  return refused(
    namesRefused(failure)
      ? SLACK_MANAGER_APP_FAILURE.NAME_REFUSED
      : SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED,
  )();
});

function manifestCall<A>(
  method: ManifestMethod,
  token: Redacted.Redacted<string>,
  params: Readonly<Record<string, string>>,
  schema: Schema.Codec<A, unknown>,
): Effect.Effect<A, SlackManagerAppRefused, HttpClient.HttpClient> {
  return slackCallReading(
    method,
    params,
    SLACK_CALL_AUTH.bearer(token),
    schema,
    SLACK_CALL_DEADLINE,
  ).pipe(Effect.catch((failure) => Effect.flatMap(appRefusalOf(failure), Effect.fail)));
}

function createFromManifest(
  token: Redacted.Redacted<string>,
  manifest: SlackManagerAppManifest,
): Effect.Effect<CreatedApp, SlackManagerAppRefused, HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const created = yield* manifestCall(
      SLACK_METHOD.APPS_MANIFEST_CREATE,
      token,
      { manifest: JSON.stringify(manifest) },
      CreatedSchema,
    );

    return {
      appId: created.app_id,
      clientId: created.credentials.client_id,
      clientSecret: Redacted.make(created.credentials.client_secret),
      signingSecret: Redacted.make(created.credentials.signing_secret),
    };
  });
}

interface ManagerNaming {
  readonly title: string;
  readonly memberNames: readonly string[];
  readonly creatorName: string | undefined;
}

const managerNaming = Effect.fn("web/slackManagerNaming")(function* (agent: Agent) {
  const members = yield* hostedStoreOrUnavailable(listMembers(agent.organizationId));

  return {
    title: slackManagerTitle(agent, members),
    memberNames: members.map((member) => member.name),
    creatorName: members.find((member) => member.userId === agent.userId)?.name,
  } satisfies ManagerNaming;
});

const managerManifest = Effect.fn("web/slackManagerManifest")(function* (
  agent: Agent,
  naming: ManagerNaming,
  handle: string | null,
  origin: string,
) {
  const pageLink = yield* hostedStoreOrUnavailable(
    agentLink(agent.userId, agent.organizationId, agent.id),
  );

  return slackManagerAppManifest({ agentId: agent.id, ...naming, pageLink, handle, origin });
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

  const manifest = yield* managerManifest(agent, yield* managerNaming(agent), app.handle, origin);

  yield* manifestCall(
    SLACK_METHOD.APPS_MANIFEST_UPDATE,
    token,
    { app_id: app.appId, manifest: JSON.stringify(manifest) },
    Schema.Unknown,
  );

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
  const channelNames = handle === null ? yield* workspaceChannelNames(organizationId) : undefined;

  const named =
    handle ?? slackManagerDefaultHandle(naming.title, naming.memberNames, channelNames ?? []);

  const created = yield* createFromManifest(
    token,
    yield* managerManifest(agent, naming, named, origin),
  );

  yield* hostedStoreOrUnavailable(
    createSlackManagerApp(ring, {
      organizationId,
      agentId: agent.id,
      appId: created.appId,
      teamId: installation.value.teamId,
      clientId: created.clientId,
      clientSecret: created.clientSecret,
      signingSecret: created.signingSecret,
      createdByUserId: userId,
      handle: named,
      handlePicked: handle !== null,
    }),
  );

  if (agent.face) yield* setManagerAppIcon(token, created.appId, origin, agent.face);

  const stored = yield* hostedStoreOrUnavailable(
    slackManagerAppOfAgent(ring, organizationId, agent.id),
  );

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return stored.value;
});

export const pushedManagerSlackApp = Effect.fn("web/pushedManagerSlackApp")(
  function* (userId: string, agent: Agent, previousTitle: string | null, origin: string) {
    const ring = yield* hostedKeyRing;
    const app = yield* slackManagerAppOfAgent(ring, agent.organizationId, agent.id);

    if (Option.isNone(app)) return;

    const reached = { agent, app: app.value };

    if (app.value.handlePicked || agent.title === previousTitle) {
      return yield* syncManagerSlackApp(ring, userId, reached, origin);
    }

    const { title, memberNames } = yield* managerNaming(agent);
    const channelNames = yield* workspaceChannelNames(agent.organizationId);
    const handle = slackManagerDefaultHandle(title, memberNames, channelNames ?? []);
    const followed = { agent, app: { ...app.value, handle } };

    yield* syncManagerSlackApp(ring, userId, followed, origin);
    yield* renameSlackManagerApp(
      { organizationId: agent.organizationId, agentId: agent.id, appId: app.value.appId },
      { handle, handlePicked: false },
    );
  },
  Effect.catch((failure) =>
    Effect.logWarning("A Manager's change could not be pushed to its Slack app", failure),
  ),
);

export function slackManagerAppProcedures(seams: SlackManagerAppProcedureSeams) {
  const resource = hosted.slackManagerApp.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["slackManagerApp.list"], function* ({ input, db, userId }) {
      yield* hostedKeyRing;
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);
      const { id: organizationId } = workspace;

      const standings = yield* hostedStoreOrUnavailable(
        slackManagerAppStandings(userId, organizationId),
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
    create: handle(
      hostedOperations["slackManagerApp.create"],
      function* ({ input, db, userId, request }) {
        const ring = yield* hostedKeyRing;
        const agent = yield* workspaceManager(db, input.workspaceId, input.agentId);

        const existing = yield* hostedStoreOrUnavailable(
          slackManagerAppOfAgent(ring, agent.organizationId, agent.id),
        );

        if (Option.isSome(existing)) return answerOf(existing.value);
        const { origin } = new URL(request.url);
        const handle = pickedHandle(input.handle);

        return yield* createManagerSlackApp(ring, userId, agent, handle, origin).pipe(
          Effect.map(answerOf),
          Effect.catchTag("SlackManagerAppRefused", ({ failure }) =>
            Effect.succeed({ app: null, failure }),
          ),
        );
      },
    ),
    rename: handle(
      hostedOperations["slackManagerApp.rename"],
      function* ({ input, userId, request }) {
        const ring = yield* hostedKeyRing;
        const { origin } = new URL(request.url);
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
                { handle, handlePicked: true },
              ),
            ),
          ),
          Effect.flatMap((stored) =>
            stored
              ? Effect.succeed({ handle } satisfies SlackManagerAppRenameAnswer)
              : Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
          ),
          Effect.catchTag("SlackManagerAppRefused", ({ failure }) =>
            Effect.succeed({ handle: null, failure }),
          ),
        );
      },
    ),
    installUrl: handle(
      hostedOperations["slackManagerApp.installUrl"],
      function* ({ input, db, userId, request }) {
        const ring = yield* hostedKeyRing;
        const { origin } = new URL(request.url);
        const installer = { userId, organizationId: input.workspaceId, agentId: input.agentId };
        const reached = yield* readManagerApp(ring, installer);

        const app = Option.match(reached, {
          onSome: (found) =>
            syncManagerSlackApp(ring, userId, found, origin).pipe(Effect.as(found.app)),
          onNone: () =>
            workspaceManager(db, input.workspaceId, input.agentId).pipe(
              Effect.flatMap((agent) =>
                createManagerSlackApp(ring, userId, agent, pickedHandle(input.handle), origin),
              ),
            ),
        });

        return yield* app.pipe(
          Effect.flatMap((made) => slackManagerAuthorizeUrl(userId, made, origin)),
          Effect.map((url): SlackManagerAppInstallUrlAnswer => ({ url })),
          Effect.catchTag("SlackManagerAppRefused", ({ failure }) =>
            Effect.succeed({ url: null, failure }),
          ),
        );
      },
    ),
  });
}
