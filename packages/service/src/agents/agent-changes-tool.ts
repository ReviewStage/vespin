import { besideOwn, readAgentRepositories } from "@repo/database/models/agent-repositories";
import { type Agent, hasHomeRepository } from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_STATUS,
  type AgentPullRequest,
  CHANGED_FILE_STATUS,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { sameRepository } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  HOSTED_API_ERROR,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { FAN_OUT } from "../fan-out.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentReadCall,
  type AgentToolServices,
  agentToolRejected,
  answerableAgentOf,
  callerUserId,
  cutOnLine,
  orStoreRefusal,
  pullRequestMention,
  standingsOf,
} from "./agent-tools.js";
import { githubReadRefusal, homeSubjectOf } from "./asked-pull-request.js";
import {
  agentPublishedUnwritten,
  agentPullRequestReach,
  extraPublishedUnwritten,
  repositoryPullRequestReach,
} from "./coder-host/published.js";
import { pullRequestChangesRead } from "./pull-request-changes.js";

const PATCH_READ_CHARS = 40_000;

const READ_AGENT_CHANGES_REFUSAL = {
  UNREADABLE:
    `Not read: name the agent by the id ${AGENT_TOOL.LIST_AGENTS} answered, and a path, if ` +
    "any, as files names it.",
  NO_FILE:
    "Not read: that agent's pull request in that repository changes no file at that path; leave " +
    "path out to list the files it changes in each repository.",
  NOT_REACHABLE:
    "Not read: the GitHub installation connected to the workspace no longer reaches that " +
    "agent's repository.",
  UNANSWERED:
    "Not read: GitHub could not be asked about that agent's pull request just now. The call " +
    "may be made again.",
} as const;

export const READ_AGENT_CHANGES_INPUT = Schema.Struct({
  agentId: describeWire(
    wireUuidSchema,
    `The agent's id, as ${AGENT_TOOL.LIST_AGENTS} answered it.`,
  ),
  path: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(4_096)),
      "One file the pull request changes, by its path from the repository's root as files " +
        "names it, to read its patch as well; leave it out to list the files alone.",
    ),
  ),
  repository: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(140)),
      "With path, the repository the file is in, as owner/name, where it is one of " +
        "otherPullRequests; leave it out for the repository the answer names first.",
    ),
  ),
});

const NOT_PUSHED_YET =
  "Nothing is pushed yet: the agent is mid-turn, and any edits it made so far stand in its " +
  "sandbox until it pushes them; its transcript shows them.";

const midTurn = (agent: Agent) =>
  Effect.map(
    Effect.result(standingsOf([agent])),
    (read) => Result.isSuccess(read) && read.success(agent).status === AGENT_STATUS.RUNNING,
  );

const readChangesAsked = Schema.decodeUnknownResult(READ_AGENT_CHANGES_INPUT);

export const READ_AGENT_CHANGES_WORDS =
  "as its Pull request and Changes tabs show it: the repository it works in, the branch it " +
  "pushed, and the pull request from it as GitHub holds it now, with its number, title, link, mention ready to paste, " +
  `state (${Object.values(PULL_REQUEST_STATE).join(", ")}), the head commit it stands on ` +
  `(headSha), which a merge names, its checks (${Object.values(CHECK_SUMMARY).join(", ")}), ` +
  "the lines it adds and removes, who opened it, its reviewers and where each stands, its " +
  "reviews that said something, and every file it changes in the order GitHub lists them, " +
  `each with what became of it (${Object.values(CHANGED_FILE_STATUS).join(", ")}) and the ` +
  "lines it adds and removes, truncated true where the list was cut short; the pull request " +
  "is null where the agent opened none yet. otherPullRequests holds, the same way, its pull " +
  "request in each other repository it pushed to, with that repository and branch, or notRead " +
  "saying why one could not be read. Name a path among its files to read that file's " +
  `patch as well, cut on a line at ${PATCH_READ_CHARS} characters with how many were left ` +
  "out, or why GitHub carried none. It only reads: the agent is not told.";

export const READ_AGENT_CHANGES_TOOL = {
  name: AGENT_TOOL.READ_AGENT_CHANGES,
  description:
    "Read what an agent of your workspace published, by its id, on any task and started by " +
    `any member, your own agent id included, ${READ_AGENT_CHANGES_WORDS}`,
  inputSchema: READ_AGENT_CHANGES_INPUT,
} as const;

function unreadWords(error: string): string {
  return error === HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE
    ? READ_AGENT_CHANGES_REFUSAL.NOT_REACHABLE
    : READ_AGENT_CHANGES_REFUSAL.UNANSWERED;
}

type ChangesRead = Effect.Success<ReturnType<typeof pullRequestChangesRead>>;

const otherPullRequestsOf = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    const others = besideOwn(agent.homeRepository, yield* readAgentRepositories(userId, agent.id));

    const read = yield* Effect.forEach(
      others,
      (other) => {
        const { repository, headBranch } = other;

        if (headBranch === null) return Effect.succeed([]);

        return Effect.gen(function* () {
          const { pullRequest } = yield* extraPublishedUnwritten(userId, agent, {
            ...other,
            headBranch,
          });

          if (pullRequest === null) return [];
          const { bearer } = yield* repositoryPullRequestReach(userId, agent, repository);
          const subject = { organizationId: agent.organizationId, repository, author: null };
          const changes = yield* pullRequestChangesRead(bearer, subject, pullRequest);

          return [{ repository, branch: headBranch, pullRequest, changes }];
        }).pipe(
          githubReadRefusal,
          Effect.catch(({ error }) =>
            Effect.succeed([{ repository, branch: headBranch, notRead: unreadWords(error) }]),
          ),
        );
      },
      { concurrency: FAN_OUT.GITHUB },
    );

    return {
      pushed: others.some((other) => other.headBranch !== null),
      pullRequests: read.flat(),
    };
  });

function pullRequestRecord(pullRequest: AgentPullRequest, changes: ChangesRead): WireRecord {
  const { headSha, files, truncated, reviewers, comments, writtenAs } = changes;

  return {
    ...pullRequest,
    mention: pullRequestMention(pullRequest),
    ...(headSha === undefined ? undefined : { headSha }),
    ...(writtenAs === undefined ? undefined : { writtenAs }),
    files: files.map((file) => ({
      path: file.path,
      previousPath: file.previousPath,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
    })),
    truncated,
    ...(reviewers === undefined
      ? undefined
      : { reviewers: reviewers.map((reviewer) => ({ ...reviewer, by: { ...reviewer.by } })) }),
    ...(comments === undefined
      ? undefined
      : { comments: comments.map((comment) => ({ ...comment, by: { ...comment.by } })) }),
  };
}

export function runReadAgentChanges(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = readChangesAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(READ_AGENT_CHANGES_REFUSAL.UNREADABLE));
  }

  const { agentId, path, repository: askedIn } = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const found = yield* answerableAgentOf(call.caller, agentId);

      if (Option.isNone(found)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_AGENT);
      const { agent } = found.value;
      const userId = callerUserId(call.caller);

      const published = yield* Effect.result(
        githubReadRefusal(agentPublishedUnwritten(userId, agent)),
      );

      if (Result.isFailure(published)) {
        return agentToolRejected(unreadWords(published.failure.error));
      }

      const { repository, branch, pullRequest } = published.success;

      const own =
        pullRequest === null || !hasHomeRepository(agent)
          ? undefined
          : yield* Effect.result(
              githubReadRefusal(
                Effect.gen(function* () {
                  const { bearer } = yield* agentPullRequestReach(userId, agent);

                  const changes = yield* pullRequestChangesRead(
                    bearer,
                    homeSubjectOf(agent),
                    pullRequest,
                  );

                  return { pullRequest, changes };
                }),
              ),
            );

      if (own !== undefined && Result.isFailure(own)) {
        return agentToolRejected(unreadWords(own.failure.error));
      }

      const others = yield* otherPullRequestsOf(userId, agent);
      const inOwn = askedIn === undefined || sameRepository(askedIn, repository);

      const holding = inOwn
        ? own?.success
        : others.pullRequests.find((other) => sameRepository(other.repository, askedIn));

      if (holding !== undefined && "notRead" in holding) {
        return agentToolRejected(holding.notRead);
      }

      const named =
        path === undefined ? undefined : holding?.changes.files.find((file) => file.path === path);

      const opened = own !== undefined || others.pullRequests.length > 0;

      if (path !== undefined && named === undefined && opened) {
        return agentToolRejected(READ_AGENT_CHANGES_REFUSAL.NO_FILE);
      }

      const patch = named?.patch == null ? undefined : cutOnLine(named.patch, PATCH_READ_CHARS);

      const unpushed =
        own === undefined && branch === null && !others.pushed && (yield* midTurn(agent));

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        repository,
        branch,
        pullRequest:
          own === undefined
            ? null
            : pullRequestRecord(own.success.pullRequest, own.success.changes),
        ...(others.pullRequests.length === 0
          ? undefined
          : {
              otherPullRequests: others.pullRequests.map((other) =>
                "notRead" in other
                  ? other
                  : {
                      repository: other.repository,
                      branch: other.branch,
                      ...pullRequestRecord(other.pullRequest, other.changes),
                    },
              ),
            }),
        ...(unpushed ? { notPushedYet: NOT_PUSHED_YET } : undefined),
        ...(named === undefined
          ? undefined
          : {
              file: {
                path: named.path,
                patch: patch?.text ?? null,
                omitted: named.omitted,
                leftOutChars: patch?.leftOutChars ?? 0,
              },
            }),
      };
    }),
  );
}
