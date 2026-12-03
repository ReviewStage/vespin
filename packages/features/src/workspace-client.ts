import { HTTP_METHOD, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type AccountCallEffects,
  accountCall,
  type CallCredential,
  callAnswered,
  jsonOf,
} from "./account-call.js";
import type {
  BillingActivityAnswer,
  BillingBreakdownAnswer,
  BillingDailyUsageAnswer,
  BillingMemberUsageAnswer,
  BillingMonthRequest,
  BillingStatusAnswer,
  BillingTokensAnswer,
} from "./billing-wire.js";
import { failureFactsSchema } from "./failure-facts.js";
import type {
  GitHubRepositoriesAnswer,
  WorkspaceTokenRepository,
} from "./github-repositories-wire.js";
import { askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
import { spelledFailure } from "./hosted-failure.js";
import { type HostedClient, hostedClient } from "./hosted-link.js";
import { type ImageBody, imageBodyOf, imageBodyUnread } from "./image-body.js";
import type { AnyLiveRead, LiveReadAsked } from "./live-read.js";
import {
  type WorkspaceSentry,
  workspaceSentryDisconnectRequestSchema,
  workspaceSentryRequestSchema,
} from "./sentry-install-wire.js";
import { workspacePhotoPath } from "./service-paths.js";
import { type HostedApiError, hostedErrorSchema, readServiceAnswer } from "./service-wire.js";
import {
  WORKSPACE_SLACK_BOT_QUERY,
  type WorkspaceSlackBot,
  workspaceSlackBotChannelRequestSchema,
  workspaceSlackBotNotificationsRequestSchema,
  workspaceSlackBotRepositoryRequestSchema,
  workspaceSlackBotRequestSchema,
} from "./slack-bot-wire.js";
import type { TaskCallResult } from "./task-client.js";
import {
  WORKSPACE_CALL_FAILURE,
  WORKSPACE_RENAMES,
  type WorkspaceCallFailure,
} from "./workspace-call.js";
import {
  type WorkspaceEnvironmentAnswer,
  type WorkspaceVariablesSaveRequest,
  workspaceVariableDeleteRequestSchema,
  workspaceVariablePutRequestSchema,
  workspaceVariablesSaveRequestSchema,
} from "./workspace-environment-wire.js";
import {
  type WorkspaceInvitation,
  workspaceInvitationCancelSchema,
  workspaceInviteRequestSchema,
} from "./workspace-invitation-wire.js";
import {
  type RunActionPut,
  type WorkspaceSandboxSetupAnswer,
  workspaceInstallScriptPutRequestSchema,
  workspaceRepositorySetupPutRequestSchema,
  workspaceRunActionsPutRequestSchema,
} from "./workspace-sandbox-setup-wire.js";
import {
  type WorkspaceSandboxSizeAnswer,
  workspaceSandboxSizePutRequestSchema,
} from "./workspace-sandbox-size-wire.js";
import {
  type Workspace,
  type WorkspaceMachinesAnswer,
  type WorkspaceMember,
  type WorkspacePhotoType,
  workspaceAppRepositoryRequestSchema,
  workspaceCreateRequestSchema,
  workspaceDeleteRequestSchema,
  workspaceExperimentSetRequestSchema,
  workspaceGithubRequestSchema,
  workspaceLeaveRequestSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleSchema,
  workspacePhotoSetRequestSchema,
  workspacePhotoTypeSchema,
  workspaceRenameRequestSchema,
  workspaceSlugSetRequestSchema,
  workspaceTokenRepositoryRequestSchema,
  workspaceTransferSchema,
} from "./workspace-wire.js";

/**
 * workspace-client.ts -- the account's workspaces as the host asks the service for them: the list, a workspace created, renamed, given a slug or a photo, or handed over, a GitHub organization connected or disconnected, its members read, removed, given a role, or left, and its members' machines read.
 *
 * Every call is the account call, so the bearer is read fresh per attempt
 * and a 401 is renewed and retried once. A workspace's photo is read apart
 * from the list, as its bytes. A list that did not come back is
 * nothing, because the one thing a caller does without it is keep the
 * workspaces it last read; every other call answers a result, because its
 * caller draws why it did not happen: the account's role does not allow
 * it, the workspace is not one it is in, or no answer came. Each procedure
 * is asked through `hostedCall`, so a refusal is read as its contract
 * declares it, in the words `workspace-call.ts` derives from them.
 */

/** One workspace call's answer, or why there is none. */
export type WorkspaceCallResult<Answer> = TaskCallResult<Answer, WorkspaceCallFailure>;

export interface HostedWorkspaceClientOptions {
  /** What authorizes each call on the signed-in account, read fresh for every attempt. */
  credential: CallCredential;
  /** The hosted service origin, without a trailing slash. */
  serviceBaseUrl: string;
  requestTimeoutMs?: number;
}

const UNANSWERED = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

const isFailureFacts = Schema.is(failureFactsSchema);

/** The workspace failure a refusal is read as, where it is one a workspace call names. */
function workspaceFailureOf(refusal: HostedApiError): WorkspaceCallFailure | undefined {
  const failure = spelledFailure(refusal, { as: WORKSPACE_RENAMES });

  return Object.values(WORKSPACE_CALL_FAILURE).find((each) => each === failure);
}

/** The refusal a refused answer carries, where it is one named here; unanswered otherwise. */
function refusedAs(payload: UnparsedWireValue): WorkspaceCallResult<never> {
  const refusal = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));
  const failure = refusal === undefined ? undefined : workspaceFailureOf(refusal);

  return failure === undefined ? UNANSWERED : { ok: false, failure };
}

/** How a call failed, as `hostedCall` answers it beside the procedure's output, which never carries a failure. */
type Failed<Answered> = Extract<Answered, { readonly failure: string }>;

/** Whether a call's answer is how it failed rather than its output. */
function failedCall<Answered extends object>(answered: Answered): answered is Failed<Answered> {
  return "failure" in answered;
}

/**
 * A procedure's answer (`hostedCall`) as a result: its output picked, or
 * why it failed: its failure, with the facts of what failed beneath a call
 * that reached no answer, which a window reports and never draws, and a
 * refusal's fields left out. The result's failure is the call's own, so
 * a method answering a workspace result holds each to the workspace's words.
 */
function resultOf<Answered extends object, Picked>(
  called: Effect.Effect<Answered, never, HttpClient.HttpClient>,
  pick: (answer: Exclude<Answered, Failed<Answered>>) => Picked,
): Effect.Effect<
  TaskCallResult<Picked, Failed<Answered>["failure"]>,
  never,
  HttpClient.HttpClient
> {
  return Effect.map(called, (answered) => {
    if (failedCall(answered)) {
      const { failure } = answered;
      const cause = "cause" in answered ? answered.cause : undefined;

      return isFailureFacts(cause)
        ? ({ ok: false, failure, cause } as const)
        : ({ ok: false, failure } as const);
    }

    // SAFETY: an answer that carries a failure is how the call failed, and every other one is the procedure's output.
    return { ok: true, answer: pick(answered as Exclude<Answered, Failed<Answered>>) } as const;
  });
}

export class HostedWorkspaceClient {
  readonly #call: AccountCallEffects;
  /** The hosted contract's client under the account's credential. */
  readonly #hosted: HostedClient;

  constructor(options: HostedWorkspaceClientOptions) {
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
    this.#call = accountCall({
      baseUrl: options.serviceBaseUrl,
      credential: options.credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  /** A declared live read sealed for following, or polled where `poll` asks (`askLiveRead`). */
  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

  /** A workspace created with the name given, the account its owner; a name the service would refuse by shape never travels. */
  create(
    name: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(workspaceCreateRequestSchema)({ name }));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.create, admitted),
      (answer) => answer.workspace,
    );
  }

  /** The workspace renamed by an owner or admin, answering it as it then stands; a name the service would refuse by shape never travels. */
  rename(
    workspaceId: string,
    name: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRenameRequestSchema)({ workspaceId, name }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.rename, admitted),
      (answer) => answer.workspace,
    );
  }

  /** One experiment turned on or off for everyone in the workspace by an owner or admin, answering the workspace as it then stands. */
  setExperiment(
    workspaceId: string,
    experiment: string,
    on: boolean,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceExperimentSetRequestSchema)({ workspaceId, experiment, on }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.setExperiment, admitted),
      (answer) => answer.workspace,
    );
  }

  /** The workspace's slug changed by its owner, answering it under its new slug; the service reads the slug's spelling itself, so a refusal names why. */
  setSlug(
    workspaceId: string,
    slug: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlugSetRequestSchema)({ workspaceId, slug }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.setSlug, admitted, { as: WORKSPACE_RENAMES }),
      (answer) => answer.workspace,
    );
  }

  /** The workspace's photo set as a `data:` URL, or removed with null, by an owner or admin, answering the workspace as it then stands; a photo the service would refuse by shape never travels. */
  setPhoto(
    workspaceId: string,
    photo: string | null,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspacePhotoSetRequestSchema)({ workspaceId, photo }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.setPhoto, admitted),
      (answer) => answer.workspace,
    );
  }

  /** Where the browser goes to connect a GitHub organization to the workspace: the App's install address, carrying a single-use intent. */
  githubConnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceGithubRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceGithub.connect, admitted),
      (answer) => answer.url,
    );
  }

  /** The workspace's GitHub organization disconnected, answering the workspace as it then stands. */
  githubDisconnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceGithubRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceGithub.disconnect, admitted),
      (answer) => answer.workspace,
    );
  }

  /** Where the browser goes to install our Sentry integration for the workspace: Sentry's install address, carrying a single-use intent. */
  sentryInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSentryRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSentry.install, admitted),
      (answer) => answer.url,
    );
  }

  /** One of the workspace's Sentry installations disconnected, answering the workspace's Sentry as it then stands. */
  sentryDisconnect(
    workspaceId: string,
    installationId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSentry>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSentryDisconnectRequestSchema)({ workspaceId, installationId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSentry.disconnect, admitted),
      (answer) => answer,
    );
  }
  /** Whether the deployment holds our Slack bot, and the Slack team the workspace's bot is connected to. */
  slackBot(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.read, {
        [WORKSPACE_SLACK_BOT_QUERY.WORKSPACE_ID]: admitted.workspaceId,
      }),
      (answer) => answer,
    );
  }

  /** The workspace's Slack bot connected to the team its token answers for, answering the bot as it then stands. */
  slackBotConnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.connect, admitted),
      (answer) => answer,
    );
  }

  /** Where the browser goes to Add to Slack for the workspace: Slack's authorize address for our Slack app, carrying a single-use intent. */
  slackBotInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.install, admitted),
      (answer) => answer.url,
    );
  }

  /** The workspace's Slack bot disconnected, answering the bot as it then stands. */
  slackBotDisconnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.disconnect, admitted),
      (answer) => answer,
    );
  }

  /** The reader's own Slack notifications turned on or off, answering the bot as it then stands. */
  slackBotNotifications(
    workspaceId: string,
    notifications: boolean,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotNotificationsRequestSchema)({ workspaceId, notifications }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.notifications, admitted),
      (answer) => answer,
    );
  }

  /** The workspace's default repository for Slack starts named or cleared by an owner or admin, answering the bot as it then stands. */
  slackBotRepository(
    params: typeof workspaceSlackBotRepositoryRequestSchema.Type,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotRepositoryRequestSchema)(params),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.repository, admitted, { as: WORKSPACE_RENAMES }),
      (answer) => answer,
    );
  }

  /** One channel's bot membership or default repository changed by an owner or admin, answering the bot as it then stands. */
  slackBotChannel(
    params: typeof workspaceSlackBotChannelRequestSchema.Type,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSlackBotChannelRequestSchema)(params),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.channel, admitted, { as: WORKSPACE_RENAMES }),
      (answer) => answer,
    );
  }

  /**
   * One workspace's photo, fetched under the account: its bytes in base64
   * under its media type, where the service answered with one a photo may
   * be; not found where the workspace is not one the account is in or holds
   * no photo; unanswered for anything else, another media type included, so
   * nothing the window draws is a type it did not expect.
   */
  photo(
    workspaceId: string,
  ): Effect.Effect<
    WorkspaceCallResult<ImageBody<WorkspacePhotoType>>,
    never,
    HttpClient.HttpClient
  > {
    const send = this.#call.send;

    return Effect.gen(function* () {
      const answer = yield* send({
        method: HTTP_METHOD.GET,
        path: workspacePhotoPath(workspaceId),
      });

      if (!callAnswered(answer)) return UNANSWERED;

      if (!answer.response.ok) return refusedAs(unparsedWire(yield* jsonOf(answer.response)));
      const image = yield* imageBodyOf(answer.response, workspacePhotoTypeSchema);

      return image === undefined || imageBodyUnread(image)
        ? UNANSWERED
        : { ok: true, answer: image };
    });
  }

  /** The repositories members added to the workspace on their own GitHub tokens, newest added first. */
  tokenRepositories(
    workspaceId: string,
  ): Effect.Effect<
    WorkspaceCallResult<readonly WorkspaceTokenRepository[]>,
    never,
    HttpClient.HttpClient
  > {
    const admitted = Result.getOrUndefined(
      readEither(workspaceLeaveRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.github.tokenRepositories, admitted),
      (answer) => answer.repositories,
    );
  }

  /**
   * A repository added to the workspace on the account's own GitHub token,
   * or removed from it, answering the workspace's token repositories as they
   * then stand; a request the service would refuse by shape never travels.
   */
  setTokenRepository(
    workspaceId: string,
    repository: string,
    added: boolean,
  ): Effect.Effect<
    WorkspaceCallResult<readonly WorkspaceTokenRepository[]>,
    never,
    HttpClient.HttpClient
  > {
    const admitted = Result.getOrUndefined(
      readEither(workspaceTokenRepositoryRequestSchema)({ workspaceId, repository, added }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.github.setTokenRepository, admitted, { as: WORKSPACE_RENAMES }),
      (answer) => answer.repositories,
    );
  }

  /**
   * A repository the workspace's GitHub App installation reaches, checked or
   * unchecked for the workspace, answering the workspace's repositories as
   * they then stand; a request the service would refuse by shape never
   * travels.
   */
  setAppRepository(
    workspaceId: string,
    repository: string,
    checked: boolean,
  ): Effect.Effect<WorkspaceCallResult<GitHubRepositoriesAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceAppRepositoryRequestSchema)({ workspaceId, repository, checked }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.github.setAppRepository, admitted, { as: WORKSPACE_RENAMES }),
      (answer) => answer,
    );
  }

  /** The workspace's environment variables, as any member reads them: never a secret's value. */
  environment(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceEnvironment.list, { workspaceId }),
      (answer) => answer,
    );
  }

  /** One environment variable set by an owner or admin, replacing a value of that name, answering the variables as they then stand; a variable the service would refuse by shape never travels. */
  putVariable(
    workspaceId: string,
    name: string,
    value: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceVariablePutRequestSchema)({ workspaceId, name, value }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceEnvironment.put, admitted),
      (answer) => answer,
    );
  }

  /** The machines of the workspace's members, or of one member where `userId` names one, as any member of it reads them: each one's id, name, platform, and whose it is. */
  machines(
    workspaceId: string,
    userId?: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceMachinesAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(
        this.#hosted.workspaces.machines,
        userId === undefined ? { workspaceId } : { workspaceId, userId },
      ),
      (answer) => answer,
    );
  }

  /** The workspace's cloud sandbox setup, its install script and each repository's setup script, as any member reads it. */
  sandboxSetup(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSetup.read, { workspaceId }),
      (answer) => answer,
    );
  }

  /** The workspace's install script saved by an owner or admin, an empty one removing it, answering the setup as it then stands; a script the service would refuse by shape never travels. */
  putInstallScript(
    workspaceId: string,
    script: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceInstallScriptPutRequestSchema)({ workspaceId, script }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSetup.putInstall, admitted),
      (answer) => answer,
    );
  }

  /** A repository's setup script saved by an owner or admin, an empty one removing it, answering the setup as it then stands; a script the service would refuse by shape never travels. */
  putRepositorySetup(
    workspaceId: string,
    repository: string,
    script: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRepositorySetupPutRequestSchema)({
        workspaceId,
        repository,
        script,
      }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSetup.putRepository, admitted),
      (answer) => answer,
    );
  }

  /** A repository's run actions saved by an owner or admin, the whole list in its order, an empty list removing it, answering the setup as it then stands; a list the service would refuse by shape never travels. */
  putRunActions(
    workspaceId: string,
    repository: string,
    actions: readonly RunActionPut[],
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRunActionsPutRequestSchema)({ workspaceId, repository, actions }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSetup.putRunActions, admitted),
      (answer) => answer,
    );
  }

  /** The workspace's billing as its owners and admins read it: whether billing is on, whether it is set up or blocked, and this month's usage against the included allowance. */
  billingStatus(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<BillingStatusAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.status, { workspaceId }), (answer) => answer);
  }

  /** This month's usage by member: every member's to an owner or admin, the reader's own to a member. */
  billingMembers(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<BillingMemberUsageAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.members, { workspaceId }), (answer) => answer);
  }

  /** A UTC month's usage by day and member, this month where none is named: every member's to an owner or admin, the reader's own to a member. */
  billingDaily(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingDailyUsageAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.daily, request), (answer) => answer);
  }

  /** A UTC month's usage by repository and its most costly agents, this month where none is named: every member's to an owner or admin, the reader's own to a member. */
  billingBreakdown(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingBreakdownAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.breakdown, request), (answer) => answer);
  }

  /** A UTC month's tokens by member and model, this month where none is named: every member's to an owner or admin, the reader's own to a member. */
  billingTokens(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingTokensAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.tokens, request), (answer) => answer);
  }

  /** A UTC month's coding agents started and pull requests merged, this month where none is named: every member's to an owner or admin, the reader's own to a member. */
  billingActivity(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingActivityAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.activity, request), (answer) => answer);
  }

  /** The address of Stripe's Checkout page where the workspace's billing is set up. */
  billingSetup(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.billing.setup, { workspaceId }),
      (answer) => answer.url,
    );
  }

  /** The address of Stripe's Customer Portal page where the workspace's card is changed and its invoices read. */
  billingPortal(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.billing.portal, { workspaceId }),
      (answer) => answer.url,
    );
  }

  /** The workspace's cloud sandbox size, the vCPUs its agents' sandboxes open with, as any member reads it. */
  sandboxSize(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSizeAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSize.read, { workspaceId }),
      (answer) => answer,
    );
  }

  /** The workspace's cloud sandbox size chosen by an owner or admin, answering the size as it then stands; a size the service would refuse by shape never travels. */
  putSandboxSize(
    workspaceId: string,
    vcpus: number,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSizeAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceSandboxSizePutRequestSchema)({ workspaceId, vcpus }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSize.put, admitted),
      (answer) => answer,
    );
  }

  /** Several environment variables set at once by an owner or admin, all or none, answering the variables as they then stand; a save the service would refuse by shape never travels. */
  saveVariables(
    request: WorkspaceVariablesSaveRequest,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceVariablesSaveRequestSchema)(request),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceEnvironment.save, admitted),
      (answer) => answer,
    );
  }

  /** One environment variable deleted by an owner or admin, answering the variables that remain. */
  deleteVariable(
    workspaceId: string,
    name: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceVariableDeleteRequestSchema)({ workspaceId, name }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceEnvironment.delete, admitted),
      (answer) => answer,
    );
  }

  /** One member removed by an owner or admin, answering the members who remain; an id the service would refuse by shape never travels. */
  removeMember(
    workspaceId: string,
    userId: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceMemberRemovalSchema)({ workspaceId, userId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.removeMember, admitted),
      (answer) => answer.members,
    );
  }

  /** Another member made an admin or an admin a member by the owner, answering the members as they then stand; a role the service would refuse by shape never travels. */
  changeRole(
    workspaceId: string,
    userId: string,
    role: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceMemberRoleSchema)({ workspaceId, userId, role }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.changeRole, admitted),
      (answer) => answer.members,
    );
  }

  /** The workspace handed by its owner to one of its admins, the owner becoming an admin, answering the members as they then stand. */
  transfer(
    workspaceId: string,
    userId: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceTransferSchema)({ workspaceId, userId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.transfer, admitted),
      (answer) => answer.members,
    );
  }

  /** The account leaves the workspace, answering the workspace left; an answer naming another workspace is no answer. */
  leave(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceLeaveRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      resultOf(hostedCall(this.#hosted.workspaces.leave, admitted), (answer) => answer.workspaceId),
      (left) => (left.ok && left.answer !== workspaceId ? UNANSWERED : left),
    );
  }

  /** The owner deletes the workspace, answering the workspace deleted, refused where `ifAlone` and anyone else is a member; an answer naming another workspace is no answer. */
  delete(
    workspaceId: string,
    ifAlone?: true,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceDeleteRequestSchema)(
        ifAlone === undefined ? { workspaceId } : { workspaceId, ifAlone },
      ),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return Effect.map(
      resultOf(
        hostedCall(this.#hosted.workspaces.delete, admitted),
        (answer) => answer.workspaceId,
      ),
      (deleted) => (deleted.ok && deleted.answer !== workspaceId ? UNANSWERED : deleted),
    );
  }

  /** An invitation to the workspace for the address, as the role given, answering it with its accept link; an address the service would refuse by shape never travels. */
  invite(
    workspaceId: string,
    email: string,
    role: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceInvitation>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceInviteRequestSchema)({ workspaceId, email, role }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceInvitations.invite, admitted),
      (answer) => answer.invitation,
    );
  }

  /** A pending invitation canceled, answering those still pending; an id the service would refuse by shape never travels. */
  cancelInvitation(
    workspaceId: string,
    invitationId: string,
  ): Effect.Effect<
    WorkspaceCallResult<readonly WorkspaceInvitation[]>,
    never,
    HttpClient.HttpClient
  > {
    const admitted = Result.getOrUndefined(
      readEither(workspaceInvitationCancelSchema)({ workspaceId, invitationId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceInvitations.cancel, admitted),
      (answer) => answer.invitations,
    );
  }
}
