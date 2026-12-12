import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { type AccountCallEffects, accountCall, type HostedServiceOptions } from "./account-call.js";
import { AGENT_CALL_FAILURE, type AgentGitHubImageView } from "./agent-view.js";
import type { ConversationPage } from "./agent-wire.js";
import { hostedCall } from "./hosted-call.js";
import { HOSTED_DEADLINE, type HostedClient, hostedClient } from "./hosted-link.js";
import {
  PULL_REQUEST_CHAPTERS_RENAMES,
  type PullRequestChaptersAnswerView,
} from "./pull-request-chapters-view.js";
import type {
  RepositoryChangesAnswerView,
  RepositoryEditHistoryAnswerView,
  RepositoryEditHistoryParams,
  RepositoryOverviewChecksAnswerView,
  RepositoryOverviewConversationAnswerView,
  RepositoryOverviewPullRequestAnswerView,
  RepositoryPullRequestAnswerView,
  RepositoryPullRequestParams,
  RepositoryPullRequestViewedAnswerView,
  RepositoryPullRequestWriteAnswerView,
  RepositoryReviewOptionsAnswerView,
} from "./pull-request-view.js";
import {
  type PullRequestActionRequest,
  pullRequestActionRequestSchema,
} from "./pull-request-write-wire.js";
import { servedGitHubImage } from "./served-bytes.js";
import { pullRequestGitHubImagePath } from "./service-paths.js";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

export interface ConversationPaging {
  readonly page: ConversationPage;
  readonly cursor?: string | undefined;
}

function numberedQuery(key: RepositoryPullRequestParams) {
  return { workspaceId: key.workspaceId, repository: key.repository, number: String(key.number) };
}

export class HostedPullRequestClient {
  readonly #call: AccountCallEffects;

  readonly #hosted: HostedClient;

  constructor(options: HostedServiceOptions) {
    const { credential } = options;
    this.#hosted = hostedClient({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
    this.#call = accountCall({
      baseUrl: options.serviceBaseUrl,
      credential,
      requestTimeoutMs: options.requestTimeoutMs,
    });
  }

  pullRequest(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryPullRequestAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.pullRequest, numberedQuery(key));
  }

  changes(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryChangesAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.changes, numberedQuery(key));
  }

  overviewPullRequest(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryOverviewPullRequestAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.overviewPullRequest, numberedQuery(key));
  }

  overviewChecks(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryOverviewChecksAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.overviewChecks, numberedQuery(key));
  }

  overviewConversation(
    key: RepositoryPullRequestParams,
    paging?: ConversationPaging,
  ): Effect.Effect<RepositoryOverviewConversationAnswerView, never, HttpClient.HttpClient> {
    const paged =
      paging === undefined
        ? undefined
        : {
            page: paging.page,
            ...(paging.cursor === undefined ? undefined : { cursor: paging.cursor }),
          };

    return hostedCall(this.#hosted.pullRequests.overviewConversation, {
      ...numberedQuery(key),
      ...paged,
    });
  }

  editHistory(
    key: RepositoryEditHistoryParams,
  ): Effect.Effect<RepositoryEditHistoryAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.editHistory, {
      ...numberedQuery(key),
      subject: key.subject,
    });
  }

  reviewOptions(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryReviewOptionsAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.reviewOptions, numberedQuery(key));
  }

  viewed(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<RepositoryPullRequestViewedAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(this.#hosted.pullRequests.viewed, numberedQuery(key));
  }

  action(
    key: RepositoryPullRequestParams,
    request: PullRequestActionRequest,
  ): Effect.Effect<RepositoryPullRequestWriteAnswerView, never, HttpClient.HttpClient> {
    const admitted = Result.getOrUndefined(readEither(pullRequestActionRequestSchema)(request));

    if (admitted === undefined) return Effect.succeed(UNANSWERED);

    return hostedCall(this.#hosted.pullRequests.action, {
      query: numberedQuery(key),
      body: admitted,
    });
  }

  generateChapters(
    key: RepositoryPullRequestParams,
  ): Effect.Effect<PullRequestChaptersAnswerView, never, HttpClient.HttpClient> {
    return hostedCall(
      this.#hosted.pullRequestChapters.repositoryGenerate,
      { query: numberedQuery(key) },
      { as: PULL_REQUEST_CHAPTERS_RENAMES, deadline: HOSTED_DEADLINE.CHAPTERS },
    );
  }

  githubImage(
    place: Pick<RepositoryPullRequestParams, "workspaceId" | "repository">,
    src: string,
  ): Effect.Effect<AgentGitHubImageView, never, HttpClient.HttpClient> {
    return servedGitHubImage(this.#call, pullRequestGitHubImagePath(place, src));
  }
}
