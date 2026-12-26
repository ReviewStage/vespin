import type { AgentPullRequest } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import type { GitHubBearer } from "../github/github-app.js";
import { changesPeople } from "../github/github-people.js";
import { pullRequestByNumber, pullRequestFiles, readCommits } from "../github/pull-requests.js";
import type { PullRequestSubject } from "./asked-pull-request.js";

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
