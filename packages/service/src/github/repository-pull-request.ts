import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { AgentPullRequest } from "@repo/features/agent-wire";
import type { PullRequestActionRequest } from "@repo/features/pull-request-write-wire";
import { Effect, Option } from "effect";
import {
  actionWrite,
  countedWrite,
  type OverviewRead,
  type OverviewSubject,
  viewedAnswerOf,
  viewedRead,
} from "../agents/agent-pull-request-procedures.js";
import { githubReadRefusal, type PullRequestSubject } from "../agents/asked-pull-request.js";
import { pullRequestOfNumber } from "../agents/coder-host/published.js";
import { pullRequestChangesRead } from "../agents/pull-request-changes.js";
import {
  type MemberWrite,
  memberWriteOnReached,
  writeAnswerOf,
} from "../agents/pull-request-write.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubTokenAccess,
  markRefusedToken,
} from "./github-app.js";
import {
  overviewPullOf,
  overviewPullSubject,
  type PullRequestReadFailure,
  pullRequestByNumber,
} from "./pull-requests.js";
import { memberPlace } from "./workspace-repositories.js";

export interface PullRequestQuery {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}

interface ReachedRepository {
  readonly bearer: GitHubBearer;
  readonly access: GitHubTokenAccess;
  readonly subject: PullRequestSubject;
  readonly repositoryId: number | undefined;
}

export interface ReachedPullRequest {
  readonly bearer: GitHubBearer;
  readonly subject: PullRequestSubject;
  readonly branch: string;
  readonly pullRequest: AgentPullRequest;
}

export const reachedRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  query: Omit<PullRequestQuery, "number">,
) {
  const place = yield* memberPlace(db, query);
  const app = yield* GitHubApp;

  const minted = yield* githubReadRefusal(
    app.repositoryPullRequestToken(place.workspaceId, place.repository, place.member),
  );

  if (Option.isNone(minted)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);
  const { bearer, repository, access } = minted.value;

  const subject: PullRequestSubject = {
    organizationId: place.workspaceId,
    repository: repository.fullName,
    author: null,
  };

  return { bearer, access, subject, repositoryId: repository.id } satisfies ReachedRepository;
});

export const reachedByNumber = <A, R>(
  db: MemberDatabase,
  query: PullRequestQuery,
  read: (
    bearer: GitHubBearer,
    repository: string,
    number: number,
  ) => Effect.Effect<Option.Option<A>, PullRequestReadFailure, R>,
) =>
  Effect.gen(function* () {
    const { bearer, access, subject } = yield* reachedRepository(db, query);

    const found = yield* githubReadRefusal(
      read(bearer, subject.repository, query.number).pipe(markRefusedToken(access)),
    );

    if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { bearer, subject, found: found.value };
  });

interface ReachedOverview {
  readonly bearer: GitHubBearer;
  readonly subject: PullRequestSubject;
  readonly pullRequest: OverviewSubject;
}

export const reachedOverview = (db: MemberDatabase, query: PullRequestQuery) =>
  Effect.map(
    reachedByNumber(db, query, overviewPullOf),
    ({ bearer, subject, found }): ReachedOverview => ({
      bearer,
      subject,
      pullRequest: { ...overviewPullSubject(found), read: found },
    }),
  );

export const reachedPullRequest = (db: MemberDatabase, query: PullRequestQuery) =>
  Effect.map(
    reachedByNumber(db, query, pullRequestOfNumber),
    ({ bearer, subject, found }): ReachedPullRequest => ({ bearer, subject, ...found }),
  );

const writtenOn = <A>(db: MemberDatabase, query: PullRequestQuery, write: MemberWrite<A>) =>
  Effect.flatMap(reachedByNumber(db, query, pullRequestByNumber), ({ subject }) =>
    memberWriteOnReached(
      db.userId,
      { repository: subject.repository, number: query.number },
      write,
    ),
  );

export function publishedOf(reached: ReachedPullRequest) {
  const { subject, branch, pullRequest } = reached;

  return { repository: subject.repository, branch, pullRequest };
}

export const changesOf = (reached: ReachedPullRequest) =>
  Effect.map(
    githubReadRefusal(pullRequestChangesRead(reached.bearer, reached.subject, reached.pullRequest)),
    (changes) => ({ pullRequest: changes }),
  );

export const overviewOf = <A, R>(
  reached: ReachedOverview,
  db: MemberDatabase,
  read: OverviewRead<A, R>,
) =>
  Effect.map(
    githubReadRefusal(read(reached.bearer, reached.subject, reached.pullRequest, db.userId)),
    (part) => ({ pullRequest: part }),
  );

export const viewedOf = (db: MemberDatabase, query: PullRequestQuery) =>
  Effect.map(writtenOn(db, query, viewedRead), viewedAnswerOf);

export const actionOn = (
  db: MemberDatabase,
  query: PullRequestQuery,
  request: PullRequestActionRequest,
) =>
  Effect.tap(writtenOn(db, query, actionWrite(request)), (written) =>
    countedWrite(db.userId, query.workspaceId, request, written),
  ).pipe(Effect.map(writeAnswerOf));
