import { besideOwn, readAgentRepositories } from "@repo/database/models/agent-repositories";
import type { Agent } from "@repo/database/models/agent-store";
import type { AgentPullRequest } from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import { FAN_OUT } from "../fan-out.js";
import type { GitHubBearer } from "../github/github-app.js";
import { changesPeople } from "../github/github-people.js";
import { pullRequestByNumber, pullRequestFiles, readCommits } from "../github/pull-requests.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { PullRequestSubject } from "./asked-pull-request.js";
import { repositoryPullRequestReach } from "./coder-host/published.js";

export const pullRequestChangesRead = (
  bearer: GitHubBearer,
  subject: PullRequestSubject,
  pullRequest: AgentPullRequest,
) =>
  Effect.gen(function* () {
    const [files, people, whole] = yield* Effect.all(
      [
        pullRequestFiles(bearer, subject.repository, pullRequest),
        changesPeople(bearer, subject, pullRequest.number),
        Effect.orElseSucceed(
          pullRequestByNumber(bearer, subject.repository, pullRequest.number),
          () => Option.none(),
        ),
      ],
      { concurrency: "unbounded" },
    );

    const commits = yield* readCommits(bearer, subject.repository, whole, files.files);

    return {
      repository: subject.repository,
      url: pullRequest.url,
      ...commits,
      ...files,
      files: files.files.map((file) => ({ ...file, repository: subject.repository })),
      ...people,
      ...(subject.author === null ? undefined : { writtenAs: subject.author }),
    };
  });

export const otherChangesOf = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    const repositories = yield* hostedStoreOrUnavailable(readAgentRepositories(userId, agent.id));

    const read = yield* Effect.forEach(
      besideOwn(agent.repository, repositories),
      ({ repository, headBranch, pullRequest }) => {
        if (pullRequest === null) return Effect.succeed([]);

        return Effect.gen(function* () {
          const { bearer } = yield* repositoryPullRequestReach(userId, agent, repository);
          const subject = { organizationId: agent.organizationId, repository, author: null };
          const changes = yield* pullRequestChangesRead(bearer, subject, pullRequest);

          return [{ repository, branch: headBranch, pullRequest, changes }];
        }).pipe(
          Effect.catch((cause) =>
            Effect.as(
              Effect.logWarning(
                `another repository's changes could not be read: ${failureKind(cause)}`,
              ),
              [],
            ),
          ),
        );
      },
      { concurrency: FAN_OUT.GITHUB },
    );

    return read.flat();
  });
