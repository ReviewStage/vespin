import type { DatabaseServices } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { accountChaptersProvider } from "@repo/database/models/account-store";
import { type Agent, hasRepository } from "@repo/database/models/agent-store";
import {
  CHAPTER_CLAIM_OUTCOME,
  CHAPTER_GENERATION_STALE_MS,
  type ChapterClaim,
  claimChapterGeneration,
  failChapterGeneration,
  finishChapterGeneration,
  latestPullRequestChapters,
  type PullRequestChapters,
  type PullRequestChaptersEffect,
} from "@repo/database/models/pull-request-chapters-store";
import {
  PULL_REQUEST_CHAPTERS_FAILURE,
  PULL_REQUEST_CHAPTERS_STATUS,
  type PullRequestChaptersFailure,
} from "@repo/database/pull-request-chapters-vocabulary";
import {
  CHAPTERS_MODEL,
  type ChaptersModelId,
  chaptersModelOn,
} from "@repo/features/chapters-model-choice";
import { hostedOperations } from "@repo/features/contract";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import type { ModelApiProvider } from "@repo/features/provider-key-wire";
import { chapterSchema } from "@repo/features/pull-request-chapters";
import type { ChaptersGenerator } from "@repo/features/pull-request-chapters-live";
import {
  type ChaptersRunsOn,
  PULL_REQUEST_CHAPTERS_STATE,
  type PullRequestChaptersAnswer,
  type PullRequestChaptersState,
} from "@repo/features/pull-request-chapters-wire";
import { Cause, Clock, Effect, Option, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { reachedAgentById } from "../agents/agent-reach.js";
import {
  askedPullRequest,
  githubReadRefusal,
  pullRequestNumberOf,
} from "../agents/asked-pull-request.js";
import { ownKeysOf } from "../agents/coder-host/account-keys.js";
import type { OwnKey } from "../agents/coder-host/model.js";
import { agentPullRequestReach } from "../agents/coder-host/published.js";
import { HostedEnvironment } from "../environment.js";
import {
  recordServerEvent,
  SERVER_CHAPTERS_OUTCOME,
  SERVER_EVENT,
  type ServerEventActor,
} from "../events/server-events.js";
import type { GitHubApp, GitHubBearer } from "../github/github-app.js";
import {
  type GitHubPullRequest,
  pullRequestByNumber,
  pullRequestCommitMessages,
  pullRequestFiles,
} from "../github/pull-requests.js";
import { reachedByNumber, reachedRepository } from "../github/repository-pull-request.js";
import { agentWorkspace } from "../github/workspace-repository.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import {
  type ChaptersModel,
  chaptersModelOf,
  type GeneratedChapters,
  generateChapters,
} from "./chapters-generator.js";

export interface PullRequestChaptersProcedureSeams {
  resolveUserId: UserIdResolver;
  chaptersModel?: (own: OwnKey, modelId: ChaptersModelId) => ChaptersModel;
}

const decodeChapters = Schema.decodeUnknownEffect(Schema.Array(chapterSchema));

type ChaptersServices =
  | DatabaseServices
  | HostedEnvironment
  | ModelCatalog
  | GitHubApp
  | HttpClient.HttpClient;

const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, id: string) {
  const { agent } = yield* reachedAgentById(userId, id);

  return agent;
});

interface RepositoryPullRequest {
  readonly workspaceId: string;
  readonly repository: string;
  readonly number: number;
}

interface ChaptersOf {
  readonly repository: string;
  readonly organizationId: string;
}

interface ChaptersSubject extends ChaptersOf {
  readonly bearer: GitHubBearer;
  readonly pullRequest: GitHubPullRequest;
}

const subjectOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  named: string | undefined,
): Effect.fn.Return<Option.Option<ChaptersSubject>, HostedRefusal, ChaptersServices> {
  const number = yield* pullRequestNumberOf(named === undefined ? [] : [named]);
  const asked = yield* askedPullRequest(userId, agent, number);

  if (asked === null || !hasRepository(agent)) return Option.none();

  const { bearer, workspace, found } = yield* githubReadRefusal(
    Effect.gen(function* () {
      const { bearer } = yield* agentPullRequestReach(userId, agent);
      const workspace = yield* agentWorkspace(userId, agent);
      const found = yield* pullRequestByNumber(bearer, agent.repository, asked.number);

      return { bearer, workspace, found };
    }),
  );

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

  return Option.map(found, (pullRequest) => ({
    repository: agent.repository,
    organizationId: workspace.value,
    bearer,
    pullRequest,
  }));
});

export const keptUnder = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
): Effect.fn.Return<Option.Option<ChaptersOf>, HostedRefusal, ChaptersServices> {
  if (!hasRepository(agent)) return Option.none();

  const workspace = yield* githubReadRefusal(
    Effect.andThen(agentPullRequestReach(userId, agent), agentWorkspace(userId, agent)),
  );

  if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE);

  return Option.some({ repository: agent.repository, organizationId: workspace.value });
});

const stateOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  row: Option.Option<PullRequestChapters>,
): Effect.fn.Return<PullRequestChaptersState, HostedRefusal> {
  if (Option.isNone(row)) return { status: PULL_REQUEST_CHAPTERS_STATE.NONE };
  const { status, headSha, baseSha } = row.value;

  switch (status) {
    case PULL_REQUEST_CHAPTERS_STATUS.GENERATING:
      return {
        status: PULL_REQUEST_CHAPTERS_STATE.GENERATING,
        headSha,
        baseSha,
        startedAt: row.value.startedAt.getTime(),
      };
    case PULL_REQUEST_CHAPTERS_STATUS.FAILED:
      return {
        status: PULL_REQUEST_CHAPTERS_STATE.FAILED,
        headSha,
        baseSha,
        failureKind: row.value.failureKind ?? PULL_REQUEST_CHAPTERS_FAILURE.UNEXPECTED,
      };
    case PULL_REQUEST_CHAPTERS_STATUS.READY: {
      const chapters = yield* hostedStoreOrUnavailable(decodeChapters(row.value.chapters));
      const model = row.value.model;

      if (model === null || model === "") {
        yield* Effect.logWarning("ready chapters stood without their model");

        return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      }

      return { status: PULL_REQUEST_CHAPTERS_STATE.READY, headSha, baseSha, model, chapters };
    }
  }
});

const answerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  of: ChaptersOf,
  number: number,
  generator: ChaptersGenerator,
): Effect.fn.Return<PullRequestChaptersAnswer, HostedRefusal, DatabaseServices> {
  const row = yield* hostedStoreOrUnavailable(
    latestPullRequestChapters(db, of.organizationId, of.repository, number),
  );

  return { pullRequest: { number, ...generator, chapters: yield* stateOf(row) } };
});

const generatingNow = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  subject: ChaptersSubject,
) {
  const { organizationId, repository, pullRequest } = subject;

  const row = yield* hostedStoreOrUnavailable(
    latestPullRequestChapters(db, organizationId, repository, pullRequest.number),
  );

  if (Option.isNone(row)) return false;
  const now = yield* Clock.currentTimeMillis;
  const { status, headSha, startedAt } = row.value;

  return (
    status === PULL_REQUEST_CHAPTERS_STATUS.GENERATING &&
    headSha === pullRequest.headSha &&
    now - startedAt.getTime() < CHAPTER_GENERATION_STALE_MS
  );
});

const ownKeysFor = (userId: string, workspaceId: string, named: ModelApiProvider | undefined) =>
  Effect.gen(function* () {
    const environment = yield* HostedEnvironment;

    const preferred =
      named ?? (yield* hostedStoreOrUnavailable(accountChaptersProvider(yield* memberDb(userId))));

    return yield* hostedStoreOrUnavailable(ownKeysOf(userId, workspaceId, preferred, environment));
  });

const runsOnOf = (own: OwnKey): ChaptersRunsOn => ({
  provider: own.provider,
  model: chaptersModelOn(own.provider, CHAPTERS_MODEL.HAIKU),
});

const PROVIDER_ORDER: readonly ModelProvider[] = Object.values(MODEL_PROVIDER);

function generatorOf(keys: readonly OwnKey[]): ChaptersGenerator {
  const [own] = keys;

  if (own === undefined) return { generatable: false };

  const choices = [...keys]
    .sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider))
    .map(runsOnOf);

  return {
    generatable: true,
    runsOn: runsOnOf(own),
    ...(choices.length > 1 && { runsOnChoices: choices }),
  };
}

export const chaptersProvidersFor = (userId: string, workspaceId: string) =>
  Effect.map(ownKeysFor(userId, workspaceId, undefined), (keys): readonly ModelProvider[] =>
    PROVIDER_ORDER.filter((provider) => keys.some((own) => own.provider === provider)),
  );

export const generatorFor = (userId: string, workspaceId: string) =>
  Effect.map(ownKeysFor(userId, workspaceId, undefined), generatorOf);

interface GenerateOn {
  readonly model: ChaptersModel;
  readonly generator: ChaptersGenerator;
}

const modelOf = (
  seams: Pick<PullRequestChaptersProcedureSeams, "chaptersModel">,
  userId: string,
  workspaceId: string,
  named: ModelApiProvider | undefined,
) =>
  Effect.map(ownKeysFor(userId, workspaceId, named), (keys): GenerateOn | undefined => {
    const [own] = keys;

    return own === undefined || (named !== undefined && own.provider !== named)
      ? undefined
      : {
          model: (seams.chaptersModel ?? chaptersModelOf)(own, CHAPTERS_MODEL.HAIKU),
          generator: generatorOf(keys),
        };
  });

const agentChaptersAdmission = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
) {
  const [kept, generator] = yield* Effect.all(
    [keptUnder(userId, agent), generatorFor(userId, agent.organizationId)],
    {
      concurrency: "unbounded",
    },
  );

  return { kept, generator };
});

interface GenerationCounts {
  readonly outcome: (typeof SERVER_CHAPTERS_OUTCOME)[keyof typeof SERVER_CHAPTERS_OUTCOME];
  readonly chapters: number;
  readonly hunks: number;
}

function hunksOf(generated: GeneratedChapters): number {
  return generated.chapters.reduce((sum, chapter) => sum + chapter.hunkRefs.length, 0);
}

const generated = /* @__PURE__ */ Effect.fnUntraced(function* (
  claim: ChapterClaim,
  model: ChaptersModel,
  actor: ServerEventActor<typeof SERVER_EVENT.PULL_REQUEST_CHAPTERS_GENERATE>,
  read: {
    readonly title: string;
    readonly body: string | null;
    readonly truncated: boolean;
  } & Pick<Parameters<typeof generateChapters>[1], "files" | "commitMessages">,
) {
  const started = yield* Clock.currentTimeMillis;

  const settle = (outcome: PullRequestChaptersEffect<boolean>, counted: GenerationCounts) =>
    Effect.gen(function* () {
      yield* hostedStoreOrUnavailable(outcome);
      const duration = (yield* Clock.currentTimeMillis) - started;
      yield* recordServerEvent(SERVER_EVENT.PULL_REQUEST_CHAPTERS_GENERATE, actor, {
        ...counted,
        duration_ms: duration,
      });
    });

  const failed = (kind: PullRequestChaptersFailure) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      settle(failChapterGeneration(claim, kind, new Date(now)), {
        outcome: kind,
        chapters: 0,
        hunks: 0,
      }),
    );

  if (read.truncated) return yield* failed(PULL_REQUEST_CHAPTERS_FAILURE.TOO_LARGE);

  const told = generateChapters(model, read).pipe(
    Effect.matchEffect({
      onFailure: (failure) => failed(failure.kind),
      onSuccess: (made) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          settle(
            finishChapterGeneration(claim, {
              model: made.model,
              chapters: made.chapters,
              now: new Date(now),
            }),
            {
              outcome: SERVER_CHAPTERS_OUTCOME.READY,
              chapters: made.chapters.length,
              hunks: hunksOf(made),
            },
          ),
        ),
    }),
  );

  return yield* told.pipe(
    Effect.onError((cause) =>
      Cause.hasFails(cause)
        ? Effect.void
        : Effect.ignore(failed(PULL_REQUEST_CHAPTERS_FAILURE.UNEXPECTED)),
    ),
  );
});

const generationInput = (subject: ChaptersSubject) => {
  const { bearer, repository, pullRequest } = subject;

  return githubReadRefusal(
    Effect.all(
      [
        pullRequestFiles(bearer, repository, pullRequest),
        Effect.orElseSucceed(
          pullRequestCommitMessages(bearer, repository, pullRequest.number),
          (): readonly string[] => [],
        ),
      ],
      { concurrency: "unbounded" },
    ),
  ).pipe(
    Effect.map(([files, commitMessages]) => ({
      files: files.files,
      truncated: files.truncated,
      title: pullRequest.title,
      body: pullRequest.body ?? null,
      commitMessages,
    })),
  );
};

const generatedFor = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  on: GenerateOn,
  subject: ChaptersSubject,
) {
  const { organizationId, repository, bearer, pullRequest } = subject;
  const { model, generator } = on;

  if (pullRequest.baseSha === undefined) {
    return yield* Effect.fail(HOSTED_REFUSAL.GITHUB_UNANSWERED);
  }

  if (yield* generatingNow(db, subject)) {
    return yield* answerOf(db, subject, pullRequest.number, generator);
  }

  const read = yield* generationInput(subject);

  const after = yield* githubReadRefusal(
    pullRequestByNumber(bearer, repository, pullRequest.number),
  );

  if (Option.isNone(after)) return { pullRequest: null };

  if (after.value.headSha !== pullRequest.headSha) {
    return yield* answerOf(db, subject, pullRequest.number, generator);
  }

  const now = yield* Clock.currentTimeMillis;

  const claimed = yield* hostedStoreOrUnavailable(
    claimChapterGeneration(db, {
      organizationId,
      repository,
      pullRequestNumber: pullRequest.number,
      baseSha: pullRequest.baseSha,
      headSha: pullRequest.headSha,
      now: new Date(now),
    }),
  );

  if (claimed.outcome === CHAPTER_CLAIM_OUTCOME.CLAIMED) {
    yield* generated(
      claimed.claim,
      model,
      { userId: db.userId, workspaceId: organizationId },
      read,
    );
  }

  return yield* answerOf(db, subject, pullRequest.number, generator);
});

export const agentChaptersRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agent: Agent,
  number: number | undefined,
) {
  const asked = number ?? (yield* askedPullRequest(db.userId, agent, undefined))?.number;

  if (asked === undefined) return { pullRequest: null };
  const { kept, generator } = yield* agentChaptersAdmission(db.userId, agent);

  if (Option.isNone(kept)) return { pullRequest: null };

  return yield* answerOf(db, kept.value, asked, generator);
});

export const agentChaptersGenerate = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: Pick<PullRequestChaptersProcedureSeams, "chaptersModel">,
  db: MemberDatabase,
  agent: Agent,
  number: string | undefined,
  provider: ModelApiProvider | undefined,
) {
  const on = yield* modelOf(seams, db.userId, agent.organizationId, provider);

  if (on === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const subject = yield* subjectOf(db.userId, agent, number);

  if (Option.isNone(subject)) return { pullRequest: null };

  return yield* generatedFor(db, on, subject.value);
});

export const repositoryChaptersRead = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  query: RepositoryPullRequest,
) {
  const { subject } = yield* reachedRepository(db, query);

  return yield* answerOf(
    db,
    subject,
    query.number,
    yield* generatorFor(db.userId, query.workspaceId),
  );
});

export const repositoryChaptersGenerate = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: Pick<PullRequestChaptersProcedureSeams, "chaptersModel">,
  db: MemberDatabase,
  query: RepositoryPullRequest,
  provider: ModelApiProvider | undefined,
) {
  const { bearer, subject, found } = yield* reachedByNumber(db, query, pullRequestByNumber);
  const on = yield* modelOf(seams, db.userId, subject.organizationId, provider);

  if (on === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return yield* generatedFor(db, on, {
    repository: subject.repository,
    organizationId: subject.organizationId,
    bearer,
    pullRequest: found,
  });
});

export function pullRequestChaptersProcedures(seams: PullRequestChaptersProcedureSeams) {
  const signedIn = hosted.pullRequestChapters.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    read: handle(hostedOperations["pullRequestChapters.read"], function* ({ input, userId, db }) {
      const agent = yield* reachedAgent(userId, input.id);
      const number = yield* pullRequestNumberOf([input.number]);

      if (number === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      return yield* agentChaptersRead(db, agent, number);
    }),

    generate: handle(
      hostedOperations["pullRequestChapters.generate"],
      function* ({ input, userId, db }) {
        const agent = yield* reachedAgent(userId, input.params.id);

        return yield* agentChaptersGenerate(seams, db, agent, input.query?.number, undefined);
      },
    ),

    repositoryRead: handle(
      hostedOperations["pullRequestChapters.repositoryRead"],
      function* ({ input, db }) {
        return yield* repositoryChaptersRead(db, input);
      },
    ),

    repositoryGenerate: handle(
      hostedOperations["pullRequestChapters.repositoryGenerate"],
      function* ({ input, db }) {
        return yield* repositoryChaptersGenerate(seams, db, input.query, undefined);
      },
    ),
  });
}
