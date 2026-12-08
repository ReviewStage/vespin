import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { workspaceSlackInstallation } from "@repo/database/models/slack-installation-store";
import {
  createSlackManagerApp,
  type SlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  SLACK_MANAGER_APP_FAILURE,
  type SlackManagerAppCreateAnswer,
  type SlackManagerAppFailure,
} from "@repo/features/slack-manager-app-wire";
import { EXPERIMENT } from "@repo/settings";
import { Data, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import { listMembers } from "../accounts/workspace-members.js";
import { experimentOnIn } from "../agents/workspace-experiment-on.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
import { managerFacePictureUrl } from "./manager-face-picture-app.js";
import { SLACK_CONFIG_TOKEN_UNUSABLE, usableConfigToken } from "./slack-config-token.js";
import { slackManagerAppManifest } from "./slack-manager-app-manifest.js";

const SLACK_MANIFEST_CREATE_URL = "https://slack.com/api/apps.manifest.create";

const SLACK_ICON_SET_URL = "https://slack.com/api/apps.icon.set";

const ICON_UNANSWERED = "unanswered";

const MANIFEST_CREATE_DEADLINE = Duration.seconds(10);

const UNTITLED_MANAGER = "Manager";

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

const IconAnswerSchema = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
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

class SlackManagerAppNotCreated extends Data.TaggedError("SlackManagerAppNotCreated")<{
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

function notCreated(failure: SlackManagerAppFailure) {
  return () => new SlackManagerAppNotCreated({ failure, detail: undefined });
}

function failedAnswer(
  failure: SlackManagerAppFailure,
  detail: string | undefined,
): SlackManagerAppCreateAnswer {
  if (detail === undefined) return { app: null, failure };

  return { app: null, failure, detail };
}

function answerOf(app: Pick<SlackManagerApp, "appId" | "state">): SlackManagerAppCreateAnswer {
  return { app: { appId: app.appId, state: app.state } };
}

function createFromManifest(
  token: Redacted.Redacted<string>,
  manifest: ReturnType<typeof slackManagerAppManifest>,
): Effect.Effect<CreatedApp, SlackManagerAppNotCreated, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(SLACK_MANIFEST_CREATE_URL).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bearerToken(Redacted.value(token)),
    HttpClientRequest.bodyUrlParams({ manifest: JSON.stringify(manifest) }),
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const body = yield* client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
        Effect.scoped,
        Effect.timeout(MANIFEST_CREATE_DEADLINE),
        Effect.mapError(notCreated(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
      );

    const said = yield* Schema.decodeUnknownEffect(AnswerSchema)(body).pipe(
      Effect.mapError(notCreated(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
    );

    if (!said.ok) {
      const detail = Option.match(Schema.decodeUnknownOption(RefusalSchema)(body), {
        onNone: () => undefined,
        onSome: refusalDetail,
      });

      yield* Effect.logWarning("Slack refused to create a Manager's app", { detail });

      return yield* Effect.fail(
        new SlackManagerAppNotCreated({ failure: SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED, detail }),
      );
    }

    const created = yield* Schema.decodeUnknownEffect(CreatedSchema)(body).pipe(
      Effect.mapError(notCreated(SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED)),
    );

    return {
      appId: created.app_id,
      clientId: created.credentials.client_id,
      clientSecret: Redacted.make(created.credentials.client_secret),
      signingSecret: Redacted.make(created.credentials.signing_secret),
    };
  });
}

/** @public */
export function setIcon(
  token: Redacted.Redacted<string>,
  appId: string,
  pictureUrl: string,
): Effect.Effect<void, never, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(SLACK_ICON_SET_URL).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bearerToken(Redacted.value(token)),
    HttpClientRequest.bodyUrlParams({ app_id: appId, url: pictureUrl }),
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const said = yield* client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(IconAnswerSchema)),
        Effect.scoped,
        Effect.timeout(MANIFEST_CREATE_DEADLINE),
        Effect.option,
      );

    if (Option.isSome(said) && said.value.ok) return;

    const error = Option.match(said, {
      onNone: () => ICON_UNANSWERED,
      onSome: (answer) => answer.error ?? ICON_UNANSWERED,
    });

    yield* Effect.logWarning("A Manager's Slack app icon was not set", { appId, error });
  });
}

const workspaceManager = Effect.fn("web/slackManagerAppManager")(function* (
  userId: string,
  workspaceId: string,
  agentId: string,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  if (!(yield* experimentOnIn(workspace.id, EXPERIMENT.MANAGER_SLACK_APPS))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const agent = Option.filter(
    yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId)),
    (found) => found.organizationId === workspace.id && found.kind === AGENT_KIND.MANAGER,
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return agent.value;
});

const createManagerSlackApp = Effect.fn("web/createManagerSlackApp")(function* (
  ring: KeyRing,
  userId: string,
  agent: Agent,
  origin: string,
) {
  const organizationId = agent.organizationId;

  const installation = yield* hostedStoreOrUnavailable(workspaceSlackInstallation(organizationId));

  if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const members = yield* hostedStoreOrUnavailable(listMembers(organizationId));

  const manifest = slackManagerAppManifest({
    agentId: agent.id,
    title: agent.title?.trim() || UNTITLED_MANAGER,
    memberNames: members.map((member) => member.name),
    origin,
  });

  const token = yield* hostedStoreOrUnavailable(
    usableConfigToken(ring, organizationId, userId).pipe(
      Effect.map(Result.succeed),
      Effect.catchTag("SlackConfigTokenUnusable", (unusable) =>
        Effect.succeed(Result.fail(unusable)),
      ),
    ),
  );

  if (Result.isFailure(token)) {
    return yield* Effect.fail(notCreated(TOKEN_FAILURE[token.failure.reason])());
  }

  const created = yield* createFromManifest(token.success, manifest);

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
    }),
  );

  if (agent.face) {
    yield* setIcon(token.success, created.appId, managerFacePictureUrl(origin, agent.face));
  }

  const stored = yield* hostedStoreOrUnavailable(
    slackManagerAppOfAgent(ring, organizationId, agent.id),
  );

  if (Option.isNone(stored)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return answerOf(stored.value);
});

export function slackManagerAppProcedures(seams: SlackManagerAppProcedureSeams) {
  const held = hosted.slackManagerApp
    .use(accountMiddleware(seams.resolveUserId))
    .use(keyRingMiddleware);

  return {
    create: held.create.effect(function* ({ context, input }) {
      const agent = yield* workspaceManager(context.userId, input.workspaceId, input.agentId);

      const existing = yield* hostedStoreOrUnavailable(
        slackManagerAppOfAgent(context.ring, agent.organizationId, agent.id),
      );

      if (Option.isSome(existing)) return answerOf(existing.value);
      const { origin } = new URL(context.request.url);

      return yield* createManagerSlackApp(context.ring, context.userId, agent, origin).pipe(
        Effect.catchTag("SlackManagerAppNotCreated", ({ failure, detail }) =>
          Effect.succeed(failedAnswer(failure, detail)),
        ),
      );
    }),
  };
}
