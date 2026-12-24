import { HTTP_METHOD, type UnparsedWireValue, unparsedWire } from "@repo/wire";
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
import { admittedCall, askLiveRead, type HostedPoll, hostedCall } from "./hosted-call.js";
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
  type WorkspaceSlackBotChannels,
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
  type WorkspaceInviteBatchAnswer,
  workspaceInvitationCancelSchema,
  workspaceInviteBatchRequestSchema,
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
  workspaceAppRepositoriesRequestSchema,
  workspaceAppRepositoryRequestSchema,
  workspaceCreateRequestSchema,
  workspaceDeleteRequestSchema,
  workspaceExperimentSetRequestSchema,
  workspaceGithubMoveRequestSchema,
  workspaceGithubRequestSchema,
  workspaceLeaveRequestSchema,
  workspaceMemberRemovalSchema,
  workspaceMemberRoleSchema,
  workspacePhotoSetRequestSchema,
  workspacePhotoTypeSchema,
  workspacePullRequestFooterSetRequestSchema,
  workspaceRenameRequestSchema,
  workspaceSlugSetRequestSchema,
  workspaceTokenRepositoriesRequestSchema,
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
    return resultOf(
      admittedCall(workspaceCreateRequestSchema, { name }, (admitted) =>
        hostedCall(this.#hosted.workspaces.create, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  rename(
    workspaceId: string,
    name: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceRenameRequestSchema, { workspaceId, name }, (admitted) =>
        hostedCall(this.#hosted.workspaces.rename, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  setExperiment(
    workspaceId: string,
    experiment: string,
    on: boolean,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceExperimentSetRequestSchema,
        { workspaceId, experiment, on },
        (admitted) => hostedCall(this.#hosted.workspaces.setExperiment, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  setPullRequestFooter(
    workspaceId: string,
    on: boolean,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspacePullRequestFooterSetRequestSchema, { workspaceId, on }, (admitted) =>
        hostedCall(this.#hosted.workspaces.setPullRequestFooter, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  setSlug(
    workspaceId: string,
    slug: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceSlugSetRequestSchema, { workspaceId, slug }, (admitted) =>
        hostedCall(this.#hosted.workspaces.setSlug, admitted, { as: WORKSPACE_RENAMES }),
      ),
      (answer) => answer.workspace,
    );
  }

  setPhoto(
    workspaceId: string,
    photo: string | null,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspacePhotoSetRequestSchema, { workspaceId, photo }, (admitted) =>
        hostedCall(this.#hosted.workspaces.setPhoto, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  githubConnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceGithubRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceGithub.connect, admitted),
      ),
      (answer) => answer.url,
    );
  }

  githubDisconnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<Workspace>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceGithubRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceGithub.disconnect, admitted),
      ),
      (answer) => answer.workspace,
    );
  }

  githubMove(
    workspaceId: string,
    sourceWorkspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceGithubMoveRequestSchema,
        { workspaceId, sourceWorkspaceId },
        (admitted) => hostedCall(this.#hosted.workspaceGithub.move, admitted),
      ),
      (answer) => answer.workspaceId,
    );
  }

  linearInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceLinearRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceLinear.install, admitted),
      ),
      (answer) => answer.url,
    );
  }

  linearDisconnect(
    workspaceId: string,
    organizationId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceLinear>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceLinearDisconnectRequestSchema,
        { workspaceId, organizationId },
        (admitted) => hostedCall(this.#hosted.workspaceLinear.disconnect, admitted),
      ),
      (answer) => answer,
    );
  }

  sentryInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceSentryRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceSentry.install, admitted),
      ),
      (answer) => answer.url,
    );
  }

  sentryDisconnect(
    workspaceId: string,
    installationId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSentry>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceSentryDisconnectRequestSchema,
        { workspaceId, installationId },
        (admitted) => hostedCall(this.#hosted.workspaceSentry.disconnect, admitted),
      ),
      (answer) => answer,
    );
  }
  slackBot(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceSlackBotRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceSlackBot.read, {
          [WORKSPACE_SLACK_BOT_QUERY.WORKSPACE_ID]: admitted.workspaceId,
        }),
      ),
      (answer) => answer,
    );
  }

  slackChannels(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBotChannels>, never, HttpClient.HttpClient> {
    return resultOf(
      hostedCall(this.#hosted.workspaceSlackBot.channels, {
        [WORKSPACE_SLACK_BOT_QUERY.WORKSPACE_ID]: workspaceId,
      }),
      (answer) => answer,
    );
  }

  slackBotInstall(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceSlackBotRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceSlackBot.install, admitted),
      ),
      (answer) => answer.url,
    );
  }

  slackBotDisconnect(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSlackBot>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceSlackBotRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.workspaceSlackBot.disconnect, admitted),
      ),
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
    return resultOf(
      admittedCall(workspaceLeaveRequestSchema, { workspaceId }, (admitted) =>
        hostedCall(this.#hosted.github.tokenRepositories, admitted),
      ),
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
    return resultOf(
      admittedCall(
        workspaceTokenRepositoryRequestSchema,
        { workspaceId, repository, added },
        (admitted) =>
          hostedCall(this.#hosted.github.setTokenRepository, admitted, { as: WORKSPACE_RENAMES }),
      ),
      (answer) => answer.repositories,
    );
  }

  setTokenRepositories(
    workspaceId: string,
    repositories: readonly string[],
    added: boolean,
  ): Effect.Effect<
    WorkspaceCallResult<readonly WorkspaceTokenRepository[]>,
    never,
    HttpClient.HttpClient
  > {
    return resultOf(
      admittedCall(
        workspaceTokenRepositoriesRequestSchema,
        { workspaceId, repositories, added },
        (admitted) =>
          hostedCall(this.#hosted.github.setTokenRepositories, admitted, { as: WORKSPACE_RENAMES }),
      ),
      (answer) => answer.repositories,
    );
  }

  setAppRepository(
    workspaceId: string,
    repository: string,
    checked: boolean,
  ): Effect.Effect<WorkspaceCallResult<GitHubRepositoriesAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceAppRepositoryRequestSchema,
        { workspaceId, repository, checked },
        (admitted) =>
          hostedCall(this.#hosted.github.setAppRepository, admitted, { as: WORKSPACE_RENAMES }),
      ),
      (answer) => answer,
    );
  }

  setAppRepositories(
    workspaceId: string,
    repositories: readonly string[],
    checked: boolean,
  ): Effect.Effect<WorkspaceCallResult<GitHubRepositoriesAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceAppRepositoriesRequestSchema,
        { workspaceId, repositories, checked },
        (admitted) =>
          hostedCall(this.#hosted.github.setAppRepositories, admitted, { as: WORKSPACE_RENAMES }),
      ),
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
    return resultOf(
      admittedCall(workspaceVariablePutRequestSchema, { workspaceId, name, value }, (admitted) =>
        hostedCall(this.#hosted.workspaceEnvironment.put, admitted),
      ),
      (answer) => answer,
    );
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
    return resultOf(
      admittedCall(workspaceInstallScriptPutRequestSchema, { workspaceId, script }, (admitted) =>
        hostedCall(this.#hosted.workspaceSandboxSetup.putInstall, admitted),
      ),
      (answer) => answer,
    );
  }

  putRepositorySetup(
    workspaceId: string,
    repository: string,
    script: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceRepositorySetupPutRequestSchema,
        {
          workspaceId,
          repository,
          script,
        },
        (admitted) => hostedCall(this.#hosted.workspaceSandboxSetup.putRepository, admitted),
      ),
      (answer) => answer,
    );
  }

  putRunActions(
    workspaceId: string,
    repository: string,
    actions: readonly RunActionPut[],
  ): Effect.Effect<WorkspaceCallResult<WorkspaceSandboxSetupAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(
        workspaceRunActionsPutRequestSchema,
        { workspaceId, repository, actions },
        (admitted) => hostedCall(this.#hosted.workspaceSandboxSetup.putRunActions, admitted),
      ),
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
    return resultOf(
      admittedCall(workspaceSandboxSizePutRequestSchema, { workspaceId, vcpus }, (admitted) =>
        hostedCall(this.#hosted.workspaceSandboxSize.put, admitted),
      ),
      (answer) => answer,
    );
  }

  saveVariables(
    request: WorkspaceVariablesSaveRequest,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceVariablesSaveRequestSchema, request, (admitted) =>
        hostedCall(this.#hosted.workspaceEnvironment.save, admitted),
      ),
      (answer) => answer,
    );
  }

  deleteVariable(
    workspaceId: string,
    name: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceEnvironmentAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceVariableDeleteRequestSchema, { workspaceId, name }, (admitted) =>
        hostedCall(this.#hosted.workspaceEnvironment.delete, admitted),
      ),
      (answer) => answer,
    );
  }

  removeMember(
    workspaceId: string,
    userId: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceMemberRemovalSchema, { workspaceId, userId }, (admitted) =>
        hostedCall(this.#hosted.workspaces.removeMember, admitted),
      ),
      (answer) => answer.members,
    );
  }

  changeRole(
    workspaceId: string,
    userId: string,
    role: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceMemberRoleSchema, { workspaceId, userId, role }, (admitted) =>
        hostedCall(this.#hosted.workspaces.changeRole, admitted),
      ),
      (answer) => answer.members,
    );
  }

  transfer(
    workspaceId: string,
    userId: string,
  ): Effect.Effect<WorkspaceCallResult<readonly WorkspaceMember[]>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceTransferSchema, { workspaceId, userId }, (admitted) =>
        hostedCall(this.#hosted.workspaces.transfer, admitted),
      ),
      (answer) => answer.members,
    );
  }

  leave(
    workspaceId: string,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return Effect.map(
      resultOf(
        admittedCall(workspaceLeaveRequestSchema, { workspaceId }, (admitted) =>
          hostedCall(this.#hosted.workspaces.leave, admitted),
        ),
        (answer) => answer.workspaceId,
      ),
      (left) => (left.ok && left.answer !== workspaceId ? UNANSWERED : left),
    );
  }

  delete(
    workspaceId: string,
    ifAlone?: true,
  ): Effect.Effect<WorkspaceCallResult<string>, never, HttpClient.HttpClient> {
    return Effect.map(
      resultOf(
        admittedCall(
          workspaceDeleteRequestSchema,
          ifAlone === undefined ? { workspaceId } : { workspaceId, ifAlone },
          (admitted) => hostedCall(this.#hosted.workspaces.delete, admitted),
        ),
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
    return resultOf(
      admittedCall(workspaceInviteRequestSchema, { workspaceId, email, role }, (admitted) =>
        hostedCall(this.#hosted.workspaceInvitations.invite, admitted),
      ),
      (answer) => answer.invitation,
    );
  }

  inviteBatch(
    workspaceId: string,
    emails: readonly string[],
    role: string,
  ): Effect.Effect<WorkspaceCallResult<WorkspaceInviteBatchAnswer>, never, HttpClient.HttpClient> {
    return resultOf(
      admittedCall(workspaceInviteBatchRequestSchema, { workspaceId, emails, role }, (admitted) =>
        hostedCall(this.#hosted.workspaceInvitations.inviteBatch, admitted),
      ),
      (answer) => answer,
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
    return resultOf(
      admittedCall(workspaceInvitationCancelSchema, { workspaceId, invitationId }, (admitted) =>
        hostedCall(this.#hosted.workspaceInvitations.cancel, admitted),
      ),
      (answer) => answer.invitations,
    );
  }
}
