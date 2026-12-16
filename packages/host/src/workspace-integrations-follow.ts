import { workspaceLinearAnswerSchema } from "@repo/features/linear-install-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { workspaceSentryAnswerSchema } from "@repo/features/sentry-install-wire";
import type {
  TasksWorkspaceLinearAnswer,
  TasksWorkspaceLinearDisconnectParams,
  TasksWorkspaceParams,
  TasksWorkspaceSentryAnswer,
  TasksWorkspaceSentryDisconnectParams,
  TasksWorkspaceSlackBotAnswer,
  TasksWorkspaceSlackBotChannelParams,
  TasksWorkspaceSlackBotRepositoryParams,
} from "@repo/features/tasks-view";
import {
  type IntegrationsConfigured,
  type LinearOrganizationLiveRow,
  type SentryInstallationLiveRow,
  type SlackInstallationLiveRow,
  WORKSPACE_INTEGRATIONS_READ,
  type WorkspaceIntegrations,
  type WorkspaceIntegrationsLiveAnswer,
  type WorkspaceIntegrationsLiveRows,
  workspaceIntegrationsOfLive,
} from "@repo/features/workspace-integrations-live";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppHostReads, type AppWorkspaceIntegrations, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, keptWhile, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type TxWait,
} from "./live-follow.js";

const LINEAR_ORGANIZATION = fieldKind((row: LinearOrganizationLiveRow) => row.organizationId);

const SENTRY_INSTALLATION = fieldKind((row: SentryInstallationLiveRow) => row.installationId);

interface SlackBotRow extends SlackInstallationLiveRow {
  readonly channelRepositories: Readonly<Record<string, string>>;
  readonly channelManagers: Readonly<Record<string, string>>;
}

const SLACK_BOT = fieldKind((row: SlackBotRow) => row.workspaceId);

export interface WorkspaceIntegrationsDependencies {
  readonly seal: (
    workspaceId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceIntegrationsLiveAnswer | LiveFailure>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly slackMoved: (workspaceId: string) => Effect.Effect<void>;
  readonly tell: (held: AppWorkspaceIntegrations) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
}

const KEPT_WORKSPACES = 16;

const keptWorkspaceIntegrationsSchema = Schema.Struct({
  linear: workspaceLinearAnswerSchema,
  sentry: workspaceSentryAnswerSchema,
  slack: Schema.Struct({
    configured: Schema.Boolean,
    team: Schema.optionalKey(Schema.Struct({ id: Schema.String, name: Schema.String })),
    defaultRepository: Schema.optionalKey(Schema.String),
    channelRepositories: Schema.Record(Schema.String, Schema.String),
    channelManagers: Schema.Record(Schema.String, Schema.String),
  }),
});

function configuredOf(read: IntegrationsConfigured): IntegrationsConfigured {
  return {
    linearConfigured: read.linearConfigured,
    sentryConfigured: read.sentryConfigured,
    slackConfigured: read.slackConfigured,
  };
}

function keptWorkspaceIntegrations(store: HeldKeptStore): HeldKept<string, WorkspaceIntegrations> {
  return keptHeld(store, {
    read: "workspaceIntegrations",
    version: 3,
    entries: KEPT_WORKSPACES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: keptWorkspaceIntegrationsSchema,
    keptOf: (integrations: WorkspaceIntegrations) => integrations,
    rowsOf: (kept): WorkspaceIntegrations => kept,
  });
}

export interface HeldWorkspaceIntegrations extends HeldSlice<string> {
  readonly confirmed: (workspaceId: string, txid: string | undefined) => Effect.Effect<void>;
}

function slackBotRowOf(rows: WorkspaceIntegrationsLiveRows): readonly SlackBotRow[] {
  const [installation] = rows.slackInstallation;

  if (installation === undefined) return [];

  const channelRepositories = Object.fromEntries(
    rows.slackChannelRepositories.map((channel) => [channel.channelId, channel.repository]),
  );

  const channelManagers = Object.fromEntries(
    rows.slackChannelManagers.map((channel) => [channel.channelId, channel.managerId]),
  );

  return [{ ...installation, channelRepositories, channelManagers }];
}

function integrationsOf(
  configured: IntegrationsConfigured,
  linear: HeldRows<LinearOrganizationLiveRow>,
  sentry: HeldRows<SentryInstallationLiveRow>,
  slack: HeldRows<SlackBotRow>,
  confirmed = false,
): WorkspaceIntegrations {
  const bots = confirmed ? slack.synced() : slack.rows();

  return workspaceIntegrationsOfLive(configured, {
    linearOrganizations: confirmed ? linear.synced() : linear.rows(),
    sentryInstallations: confirmed ? sentry.synced() : sentry.rows(),
    slackInstallation: bots,
    slackChannelRepositories: bots.flatMap((bot) =>
      Object.entries(bot.channelRepositories).map(([channelId, repository]) => ({
        channelId,
        repository,
      })),
    ),
    slackChannelManagers: bots.flatMap((bot) =>
      Object.entries(bot.channelManagers).map(([channelId, managerId]) => ({
        channelId,
        managerId,
      })),
    ),
  });
}

function followIntegrations(
  dependencies: WorkspaceIntegrationsDependencies,
  workspaceId: string,
  answers: HeldAnswers<AppHostReads[typeof LIVE_READ.WORKSPACE_INTEGRATIONS]>,
  standing: (wait: TxWait | undefined) => void,
): Effect.Effect<void> {
  const userId = dependencies.accountId();

  const seal = (
    poll: boolean,
    after?: string,
  ): Effect.Effect<WorkspaceIntegrationsLiveAnswer | LiveFailure> =>
    userId === undefined
      ? Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true })
      : dependencies.seal(workspaceId, userId, poll, after);

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const first = yield* firstRead(seal(false));

      if ("failure" in first) {
        if (first.failure !== LIVE_SIGNED_OUT.failure) answers.unanswered(first.cause);

        return first.gone !== true;
      }

      yield* Effect.addFinalizer(() => Effect.sync(() => standing(undefined)));
      let configured = configuredOf(first.peek());
      let wait: TxWait | undefined;
      let answered = false;
      let team: string | null | undefined;
      let refused = false;

      const drawn: Effect.Effect<void> = Effect.sync(() => {
        if (answered) {
          answers.answered(integrationsOf(configured, linear, sentry, slack), () =>
            integrationsOf(configured, linear, sentry, slack, true),
          );
        }
      });

      const read = {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => drawn,
        confirmation: () => {
          const handed = wait;

          return handed === undefined ? undefined : (txid: string) => confirmWrite(handed, txid);
        },
      };

      const linear = yield* dependencies.pool.stand(LINEAR_ORGANIZATION, read);
      const sentry = yield* dependencies.pool.stand(SENTRY_INSTALLATION, read);
      const slack = yield* dependencies.pool.stand(SLACK_BOT, read);

      const gone = yield* followTakingRows(
        {
          poll: (after) =>
            Effect.map(seal(true, after), (sealed) => {
              if ("failure" in sealed) {
                refused ||= sealed.gone === true && sealed.failure !== LIVE_SIGNED_OUT.failure;

                return sealed;
              }

              configured = configuredOf(sealed);

              return sealed;
            }),
          onTxWait: (handed) => {
            wait = handed;
            standing(handed);
          },
        },
        first,
        WORKSPACE_INTEGRATIONS_READ.rows,
        (rows) =>
          Effect.gen(function* () {
            yield* linear.answer(rows.linearOrganizations);
            yield* sentry.answer(rows.sentryInstallations);
            yield* slack.answer(slackBotRowOf(rows));
            const now = rows.slackInstallation[0]?.teamId ?? null;
            const moved = team !== undefined && team !== now;
            team = now;
            answered = true;
            yield* drawn;

            if (moved) yield* dependencies.slackMoved(workspaceId);
          }),
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
      );

      if (!gone) return true;

      if (refused) answers.unanswered();

      return false;
    }),
  );

  return restarting(attempt);
}

export function heldWorkspaceIntegrations(
  dependencies: WorkspaceIntegrationsDependencies,
): Effect.Effect<HeldWorkspaceIntegrations, never, Scope.Scope> {
  return Effect.gen(function* () {
    const waits = new Map<string, TxWait>();

    const slice = yield* heldSlice<typeof LIVE_READ.WORKSPACE_INTEGRATIONS, string>({
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      follow: (workspaceId, answers) =>
        followIntegrations(dependencies, workspaceId, answers, (wait) => {
          if (wait === undefined) waits.delete(workspaceId);
          else waits.set(workspaceId, wait);
        }),
      tell: dependencies.tell,
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptWhile(keptWorkspaceIntegrations(dependencies.held), dependencies.reachesWorkspace),
    });

    return {
      ...slice,
      confirmed: (workspaceId, txid) =>
        Effect.suspend(() => confirmWrite(waits.get(workspaceId), txid)),
    };
  });
}

function linearAnswered(answer: TasksWorkspaceLinearAnswer): TasksWorkspaceLinearAnswer {
  if (!("linear" in answer)) return answer;
  const { txid: _txid, ...linear } = answer.linear;

  return { linear };
}

function sentryAnswered(answer: TasksWorkspaceSentryAnswer): TasksWorkspaceSentryAnswer {
  if (!("sentry" in answer)) return answer;
  const { txid: _txid, ...sentry } = answer.sentry;

  return { sentry };
}

function slackBotAnswered(answer: TasksWorkspaceSlackBotAnswer): TasksWorkspaceSlackBotAnswer {
  if (!("slackBot" in answer)) return answer;
  const { txid: _txid, ...slackBot } = answer.slackBot;

  return { slackBot };
}

function slackBotWritten(answer: TasksWorkspaceSlackBotAnswer) {
  return "slackBot" in answer
    ? { answer: slackBotAnswered(answer), txid: answer.slackBot.txid }
    : { refused: slackBotAnswered(answer) };
}

export function linearDisconnect(
  send: (params: TasksWorkspaceLinearDisconnectParams) => Effect.Effect<TasksWorkspaceLinearAnswer>,
): WriteDeclaration<
  LinearOrganizationLiveRow,
  FieldChange<LinearOrganizationLiveRow>,
  TasksWorkspaceLinearDisconnectParams,
  TasksWorkspaceLinearAnswer
> {
  return {
    kind: LINEAR_ORGANIZATION,
    keys: (params) => [params.organizationId],
    change: () => () => ROW_GONE,
    send: (params) =>
      Effect.map(send(params), (answer) =>
        "linear" in answer
          ? { answer: linearAnswered(answer), txid: answer.linear.txid }
          : { refused: linearAnswered(answer) },
      ),
  };
}

export function sentryDisconnect(
  send: (params: TasksWorkspaceSentryDisconnectParams) => Effect.Effect<TasksWorkspaceSentryAnswer>,
): WriteDeclaration<
  SentryInstallationLiveRow,
  FieldChange<SentryInstallationLiveRow>,
  TasksWorkspaceSentryDisconnectParams,
  TasksWorkspaceSentryAnswer
> {
  return {
    kind: SENTRY_INSTALLATION,
    keys: (params) => [params.installationId],
    change: () => () => ROW_GONE,
    send: (params) =>
      Effect.map(send(params), (answer) =>
        "sentry" in answer
          ? { answer: sentryAnswered(answer), txid: answer.sentry.txid }
          : { refused: sentryAnswered(answer) },
      ),
  };
}

export function slackBotDisconnect(
  send: (params: TasksWorkspaceParams) => Effect.Effect<TasksWorkspaceSlackBotAnswer>,
): WriteDeclaration<
  SlackBotRow,
  FieldChange<SlackBotRow>,
  TasksWorkspaceParams,
  TasksWorkspaceSlackBotAnswer
> {
  return {
    kind: SLACK_BOT,
    keys: (params) => [params.workspaceId],
    change: () => () => ROW_GONE,
    send: (params) => Effect.map(send(params), slackBotWritten),
  };
}

export function slackBotRepository(
  send: (
    params: TasksWorkspaceSlackBotRepositoryParams,
  ) => Effect.Effect<TasksWorkspaceSlackBotAnswer>,
): WriteDeclaration<
  SlackBotRow,
  FieldChange<SlackBotRow>,
  TasksWorkspaceSlackBotRepositoryParams,
  TasksWorkspaceSlackBotAnswer
> {
  return {
    kind: SLACK_BOT,
    keys: (params) => [params.workspaceId],
    change: (params) => () => ({ defaultRepository: params.repository }),
    send: (params) => Effect.map(send(params), slackBotWritten),
  };
}

export function slackBotChannel(
  send: (
    params: TasksWorkspaceSlackBotChannelParams,
  ) => Effect.Effect<TasksWorkspaceSlackBotAnswer>,
  answered: (
    params: TasksWorkspaceSlackBotChannelParams,
    answer: TasksWorkspaceSlackBotAnswer,
  ) => Effect.Effect<void>,
): WriteDeclaration<
  SlackBotRow,
  FieldChange<SlackBotRow>,
  TasksWorkspaceSlackBotChannelParams,
  TasksWorkspaceSlackBotAnswer
> {
  return {
    kind: SLACK_BOT,
    keys: (params) => [params.workspaceId],
    change: (params) => (row) => {
      const left = params.member === false;
      const repository = left ? null : params.repository;
      const managerId = left ? null : params.managerId;

      if (repository === undefined && managerId === undefined) return {};
      const { [params.channelId]: _repository, ...repositories } = row.channelRepositories;
      const { [params.channelId]: _manager, ...managers } = row.channelManagers;

      return {
        channelRepositories:
          repository === undefined || repository === null
            ? repositories
            : { ...repositories, [params.channelId]: repository },
        channelManagers:
          managerId === undefined || managerId === null
            ? managers
            : { ...managers, [params.channelId]: managerId },
      };
    },
    send: (params) =>
      Effect.flatMap(send(params), (answer) =>
        Effect.as(answered(params, answer), slackBotWritten(answer)),
      ),
  };
}
