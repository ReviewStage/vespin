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
  BillingActivityRequest,
  BillingBreakdownAnswer,
  BillingDailyUsageAnswer,
  BillingMemberUsageAnswer,
  BillingMonthRequest,
  BillingRangeRequest,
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
import {
  type WorkspaceLinear,
  workspaceLinearDisconnectRequestSchema,
  workspaceLinearRequestSchema,
} from "./linear-install-wire.js";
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
  WORKSPACE_RULE_QUERY,
  type WorkspaceRuleWriteAnswer,
  workspaceRuleAddRequestSchema,
  workspaceRuleApproveRequestSchema,
  workspaceRuleEditRequestSchema,
  workspaceRuleKeySchema,
} from "./workspace-rule-wire.js";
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
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSlugSetRequestSchema,
  workspaceTokenRepositoryRequestSchema,
  workspaceTransferSchema,
} from "./workspace-wire.js";

export type WorkspaceCallResult<Answer> = TaskCallResult<Answer, WorkspaceCallFailure>;

export interface HostedWorkspaceClientOptions {
  credential: CallCredential;
  serviceBaseUrl: string;
  requestTimeoutMs?: number;
}

const UNANSWERED = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

const isFailureFacts = Schema.is(failureFactsSchema);

function workspaceFailureOf(refusal: HostedApiError): WorkspaceCallFailure | undefined {
  const failure = spelledFailure(refusal, { as: WORKSPACE_RENAMES });

  return Object.values(WORKSPACE_CALL_FAILURE).find((each) => each === failure);
}

function refusedAs(payload: UnparsedWireValue): WorkspaceCallResult<never> {
  const refusal = Result.getOrUndefined(readServiceAnswer(hostedErrorSchema)(payload));
  const failure = refusal === undefined ? undefined : workspaceFailureOf(refusal);

  return failure === undefined ? UNANSWERED : { ok: false, failure };
}

type Failed<Answered> = Extract<Answered, { readonly failure: string }>;

function failedCall<Answered extends object>(answered: Answered): answered is Failed<Answered> {
  return "failure" in answered;
}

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

  liveRead<Read extends AnyLiveRead>(read: Read, params: LiveReadAsked<Read>, poll?: HostedPoll) {
    return askLiveRead(this.#hosted.live, read, params, poll);
  }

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

  setPullRequestFooter(
    workspaceId: string,
    on: boolean,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspacePullRequestFooterSetRequestSchema)({ workspaceId, on }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaces.setPullRequestFooter, admitted),
      (answer) => answer.workspace,
    );
  }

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

  linearInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceLinearRequestSchema)({ workspaceId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceLinear.install, admitted),
      (answer) => answer.url,
    );
  }

  linearDisconnect(
    workspaceId: string,
    organizationId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceLinear>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceLinearDisconnectRequestSchema)({ workspaceId, organizationId }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceLinear.disconnect, admitted),
      (answer) => answer,
    );
  }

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

  environment(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceEnvironment.list, { workspaceId }),
      (answer) => answer,
    );
  }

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

  addRule(
    workspaceId: string,
    text: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceRuleWriteAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRuleAddRequestSchema)({ workspaceId, text }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(hostedCall(this.#hosted.workspaceRules.add, admitted), (answer) => answer);
  }

  editRule(
    workspaceId: string,
    id: string,
    text: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceRuleWriteAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRuleEditRequestSchema)({ workspaceId, id, text }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(hostedCall(this.#hosted.workspaceRules.edit, admitted), (answer) => answer);
  }

  approveRule(
    workspaceId: string,
    id: string,
    text: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceRuleWriteAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRuleApproveRequestSchema)({
        workspaceId,
        id,
        ...(text === undefined ? undefined : { text }),
      }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(hostedCall(this.#hosted.workspaceRules.approve, admitted), (answer) => answer);
  }

  deleteRule(
    workspaceId: string,
    id: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceRuleWriteAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRuleKeySchema)({
        [WORKSPACE_RULE_QUERY.WORKSPACE_ID]: workspaceId,
        [WORKSPACE_RULE_QUERY.ID]: id,
      }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(
      hostedCall(this.#hosted.workspaceRules.delete, { query: admitted }),
      (answer) => answer,
    );
  }

  dismissRule(
    workspaceId: string,
    id: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceRuleWriteAnswer>, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(
      readEither(workspaceRuleKeySchema)({
        [WORKSPACE_RULE_QUERY.WORKSPACE_ID]: workspaceId,
        [WORKSPACE_RULE_QUERY.ID]: id,
      }),
    );

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return resultOf(hostedCall(this.#hosted.workspaceRules.dismiss, admitted), (answer) => answer);
  }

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

  sandboxSetup(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSetup.read, { workspaceId }),
      (answer) => answer,
    );
  }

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

  billingStatus(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<BillingStatusAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.status, { workspaceId }), (answer) => answer);
  }

  billingMembers(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<BillingMemberUsageAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.members, { workspaceId }), (answer) => answer);
  }

  billingDaily(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingDailyUsageAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.daily, request), (answer) => answer);
  }

  billingBreakdown(
    workspaceId: string,
    month: string | undefined,
  ): Effect.Effect<WorkspaceCallResult<BillingBreakdownAnswer>, never, HttpClient.HttpClient> {
    const request: BillingMonthRequest =
      month === undefined ? { workspaceId } : { workspaceId, month };

    return resultOf(hostedCall(this.#hosted.billing.breakdown, request), (answer) => answer);
  }

  billingTokens(
    request: BillingRangeRequest,
  ): Effect.Effect<WorkspaceCallResult<BillingTokensAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.tokens, request), (answer) => answer);
  }

  billingActivity(
    request: BillingActivityRequest,
  ): Effect.Effect<WorkspaceCallResult<BillingActivityAnswer>, never, HttpClient.HttpClient> {
    return resultOf(hostedCall(this.#hosted.billing.activity, request), (answer) => answer);
  }

  billingSetup(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.billing.setup, { workspaceId }),
      (answer) => answer.url,
    );
  }

  billingPortal(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.billing.portal, { workspaceId }),
      (answer) => answer.url,
    );
  }

  sandboxSize(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSizeAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceSandboxSize.read, { workspaceId }),
      (answer) => answer,
    );
  }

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
