import { describe, expect, it } from "@effect/vitest";
import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { asc, inArray } from "drizzle-orm";
import { Effect, Exit } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentPullRequest } from "../../schemas/agent-pull-request.js";
import { githubPullRequestMove } from "../../schemas/github-pull-request-move.js";
import { githubRepository } from "../../schemas/github-repository.js";
import {
  createTask,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { notePullRequestsMoved, PULL_REQUEST_MOVE } from "../github-pull-request-moves.js";
import { noteGitHubRepository } from "../github-repositories.js";
import { readTask } from "../task-store.js";

const EARLIER = new Date("2026-12-09T08:58:42Z");
const LATER = new Date("2026-12-09T10:49:46Z");

const repositoriesOf = (...ids: readonly number[]) =>
  Database.use((db) =>
    db
      .select({ id: githubRepository.id, fullName: githubRepository.fullName })
      .from(githubRepository)
      .where(inArray(githubRepository.id, [...ids]))
      .orderBy(asc(githubRepository.id)),
  );

it.layer(getTestDB())("the repositories GitHub named", (it) => {
  describe("noteGitHubRepository", () => {
    it.effect("gives a recreated repository's name and moves to its new id", () =>
      Effect.gen(function* () {
        yield* noteGitHubRepository({ id: 101, fullName: "acme/again", updatedAt: EARLIER });
        yield* notePullRequestsMoved(101, [{ number: 7 }], EARLIER, PULL_REQUEST_MOVE.CHECKS);
        yield* noteGitHubRepository({ id: 102, fullName: "Acme/Again", updatedAt: LATER });

        expect(yield* repositoriesOf(101, 102)).toEqual([{ id: 102, fullName: "Acme/Again" }]);

        const moves = yield* Database.use((db) =>
          db
            .select({
              repositoryId: githubPullRequestMove.repositoryId,
              number: githubPullRequestMove.number,
            })
            .from(githubPullRequestMove)
            .where(inArray(githubPullRequestMove.repositoryId, [101, 102])),
        );

        expect(moves).toEqual([{ repositoryId: 102, number: 7 }]);
      }),
    );

    it.effect("leaves a name with its live repository when a replaced one is seen late", () =>
      Effect.gen(function* () {
        yield* noteGitHubRepository({ id: 202, fullName: "acme/late", updatedAt: LATER });
        yield* noteGitHubRepository({ id: 201, fullName: "acme/late", updatedAt: EARLIER });

        expect(yield* repositoriesOf(201, 202)).toEqual([{ id: 202, fullName: "acme/late" }]);
      }),
    );

    it.effect("renames a repository in place, onto a name another held before", () =>
      Effect.gen(function* () {
        yield* noteGitHubRepository({ id: 301, fullName: "acme/taken", updatedAt: EARLIER });
        yield* noteGitHubRepository({ id: 302, fullName: "acme/draft", updatedAt: EARLIER });
        const userId = yield* openAccount;

        const { id: taskId } = yield* createTask(userId, {
          organizationId: yield* openWorkspace(userId),
          name: "Checkout",
          repository: "acme/draft",
          githubAccess: GITHUB_ACCESS.APP,
        });

        yield* noteGitHubRepository({ id: 302, fullName: "acme/taken", updatedAt: LATER });

        expect(yield* repositoriesOf(301, 302)).toEqual([{ id: 302, fullName: "acme/taken" }]);
        expect(yield* readTask(yield* memberDb(userId), taskId)).toMatchObject({
          value: { task: { repository: "acme/taken" } },
        });
      }),
    );
  });

  it.effect("link one pull request to an agent once, whatever the name's case", () =>
    Effect.gen(function* () {
      const userId = yield* openAccount;
      const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

      const link = (repository: string) =>
        Database.use((db) =>
          db.insert(agentPullRequest).values({
            agentId,
            repository,
            number: 7,
            headBranch: "agent/checkout",
            pullRequest: {
              number: 7,
              title: "Checkout",
              url: "https://github.com/Owner/Repo/pull/7",
              state: PULL_REQUEST_STATE.OPEN,
              checks: CHECK_SUMMARY.PASSING,
              additions: 1,
              deletions: 0,
              changedFiles: 1,
            },
          }),
        );

      yield* link("Owner/Repo");

      expect(yield* Effect.exit(link("owner/repo"))).toSatisfy(Exit.isFailure);
    }),
  );
});
