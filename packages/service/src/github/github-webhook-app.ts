import type { DatabaseServices } from "@repo/database/core/query";
import {
  GITHUB_INSTALLATION_STATUS,
  type GitHubInstallationStatus,
} from "@repo/database/github-installation-vocabulary";
import { listAgentsOnBranches } from "@repo/database/models/agent-store";
import {
  type MovedPullRequest,
  noteHeadsMoved,
  notePullRequestsMoved,
  PULL_REQUEST_MOVE,
  type PullRequestMove,
} from "@repo/database/models/github-pull-request-moves";
import {
  noteGitHubRepository,
  type RepositorySighting,
} from "@repo/database/models/github-repositories";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { HTTP_METHOD, type UnparsedWireValue, WireValueSchema } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Clock,
  Config,
  ConfigProvider,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Result,
  Schema,
} from "effect";
import {
  type HttpClient,
  HttpRouter,
  HttpServerRequest,
  type HttpServerResponse,
} from "effect/http";
import { agentPublished } from "../agents/coder-host/published.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import {
  installationMacSeedsWarmed,
  installationSeedsBuilt,
} from "../agents/host-workspace-seed.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { cadenceOrUnavailable } from "../automations/automation-cadence.js";
import { queueGithubRuns } from "../automations/automation-github.js";
import type { SessionsForAccount } from "../automations/automation-runs.js";
import { HostedEnvironment } from "../environment.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { hmacVerifier, readDelivery } from "../triggers/trigger-source.js";
import { checksRunAgain, checksStartedOf, reviewRecorded } from "./agent-milestones.js";
import {
  type AgentWake,
  agentWakeOf,
  checksCompletedWakeOf,
  wakeAgents,
  wakeHasAgent,
} from "./agent-wakes.js";
import { clearRevokedAuthorization, GitHubApp } from "./github-app.js";
import { GITHUB_DELIVERY_READ } from "./github-delivery-read-bounds.js";
import { setInstallationStatus } from "./github-installations.js";
import { actOnGitHubMention, githubMentionOf, type MentionServices } from "./github-mentions.js";

const GITHUB_WEBHOOK_PATH = "/api/github/webhook";

const DELIVERY_HEADER = {
  EVENT: "x-github-event",
  DELIVERY: "x-github-delivery",
  SIGNATURE: "x-hub-signature-256",
} as const;

const signatureHolds = hmacVerifier({
  header: DELIVERY_HEADER.SIGNATURE,
  encoding: "hex",
  prefix: "sha256=",
});

const WEBHOOK_EVENT = {
  PING: "ping",
  PULL_REQUEST: "pull_request",
  CHECK_SUITE: "check_suite",
  STATUS: "status",
  INSTALLATION: "installation",
  INSTALLATION_REPOSITORIES: "installation_repositories",
  APP_AUTHORIZATION: "github_app_authorization",
  REPOSITORY: "repository",
  PULL_REQUEST_REVIEW: "pull_request_review",
  PULL_REQUEST_REVIEW_COMMENT: "pull_request_review_comment",
  PULL_REQUEST_REVIEW_THREAD: "pull_request_review_thread",
  ISSUE_COMMENT: "issue_comment",
} as const;

const PULL_REQUEST_EVENTS: ReadonlySet<string> = new Set([
  WEBHOOK_EVENT.PULL_REQUEST,
  WEBHOOK_EVENT.PULL_REQUEST_REVIEW,
  WEBHOOK_EVENT.PULL_REQUEST_REVIEW_COMMENT,
  WEBHOOK_EVENT.PULL_REQUEST_REVIEW_THREAD,
]);

const REPOSITORY_ACTION = {
  RENAMED: "renamed",
  TRANSFERRED: "transferred",
} as const;

const AUTHORIZATION_REVOKED = "revoked";

const INSTALLATION_ACTION_STATUS: ReadonlyMap<string, GitHubInstallationStatus> = new Map([
  ["deleted", GITHUB_INSTALLATION_STATUS.DELETED],
  ["suspend", GITHUB_INSTALLATION_STATUS.SUSPENDED],
  ["unsuspend", GITHUB_INSTALLATION_STATUS.ACTIVE],
]);

const GRANT_CHANGE_ACTION = {
  ADDED: "added",
  DELETED: "deleted",
  REMOVED: "removed",
} as const;

const DRIVE_CHANGE_ACTIONS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [WEBHOOK_EVENT.INSTALLATION, new Set<string>([GRANT_CHANGE_ACTION.DELETED])],
  [WEBHOOK_EVENT.INSTALLATION_REPOSITORIES, new Set<string>([GRANT_CHANGE_ACTION.REMOVED])],
]);

const MAC_SEED_CHANGE_ACTIONS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [WEBHOOK_EVENT.INSTALLATION_REPOSITORIES, new Set<string>([GRANT_CHANGE_ACTION.ADDED])],
]);

const PULL_REQUEST_ACTIONS: ReadonlySet<string> = new Set([
  "opened",
  "reopened",
  "closed",
  "edited",
  "synchronize",
  "ready_for_review",
  "converted_to_draft",
  "enqueued",
  "dequeued",
]);

const MAXIMUM_DELIVERY_BYTES = FUNCTION_BODY_LIMIT_BYTES;

const MAXIMUM_AGENTS_PER_DELIVERY = 10;

const READ_CONCURRENCY = 4;

const RepositorySchema = Schema.Struct({
  full_name: Schema.String,
  default_branch: Schema.optionalKey(Schema.String),
});

const HeadSchema = Schema.Struct({ head: Schema.Struct({ ref: Schema.String }) });

const PullRequestDeliverySchema = Schema.Struct({
  action: Schema.String,
  repository: RepositorySchema,
  pull_request: HeadSchema,
});

const CheckSuiteDeliverySchema = Schema.Struct({
  repository: RepositorySchema,
  check_suite: Schema.Struct({
    head_branch: Schema.NullOr(Schema.String),
    pull_requests: Schema.Array(HeadSchema),
  }),
});

const StatusDeliverySchema = Schema.Struct({
  repository: RepositorySchema,
  branches: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const MovedHeadSchema = Schema.Struct({ ref: Schema.String, sha: Schema.String });

const PullRequestMovedSchema = Schema.Struct({
  pull_request: Schema.Struct({ number: Schema.Int, head: MovedHeadSchema }),
});

const IssueMovedSchema = Schema.Struct({
  issue: Schema.Struct({
    number: Schema.Int,
    pull_request: Schema.optionalKey(Schema.Struct({})),
  }),
});

const CheckSuiteMovedSchema = Schema.Struct({
  check_suite: Schema.Struct({
    head_branch: Schema.NullOr(Schema.String),
    pull_requests: Schema.Array(Schema.Struct({ number: Schema.Int, head: MovedHeadSchema })),
  }),
});

const StatusMovedSchema = Schema.Struct({
  branches: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const InstallationDeliverySchema = Schema.Struct({
  action: Schema.String,
  installation: Schema.Struct({ id: Schema.Number }),
});

const SightedDeliverySchema = Schema.Struct({
  repository: Schema.Struct({
    id: Schema.Number,
    full_name: Schema.String,
    updated_at: Schema.DateFromString,
  }),
});

const OwnerLoginSchema = Schema.Struct({ login: Schema.String });

const RepositoryChangeDeliverySchema = Schema.Struct({
  action: Schema.String,
  repository: Schema.Struct({ name: Schema.String, owner: OwnerLoginSchema }),
  changes: Schema.Struct({
    repository: Schema.optionalKey(Schema.Struct({ name: Schema.Struct({ from: Schema.String }) })),
    owner: Schema.optionalKey(
      Schema.Struct({
        from: Schema.Struct({
          user: Schema.optionalKey(OwnerLoginSchema),
          organization: Schema.optionalKey(OwnerLoginSchema),
        }),
      }),
    ),
  }),
});

const AuthorizationDeliverySchema = Schema.Struct({
  action: Schema.String,
  sender: Schema.Struct({ id: Schema.Number }),
});

interface DeliveryTarget {
  readonly repository: string;
  readonly branches: readonly string[];
}

function branchesOf(
  named: readonly (string | null)[],
  defaultBranch: string | undefined,
): readonly string[] {
  return [
    ...new Set(
      named.filter((branch): branch is string => branch !== null && branch !== defaultBranch),
    ),
  ];
}

function deliveryTarget(event: string, payload: UnparsedWireValue): DeliveryTarget | undefined {
  switch (event) {
    case WEBHOOK_EVENT.PULL_REQUEST: {
      const read = readDelivery(PullRequestDeliverySchema, payload);

      if (Result.isFailure(read) || !PULL_REQUEST_ACTIONS.has(read.success.action))
        return undefined;

      return {
        repository: read.success.repository.full_name,
        branches: branchesOf(
          [read.success.pull_request.head.ref],
          read.success.repository.default_branch,
        ),
      };
    }

    case WEBHOOK_EVENT.CHECK_SUITE: {
      const read = readDelivery(CheckSuiteDeliverySchema, payload);

      if (Result.isFailure(read)) return undefined;
      const suite = read.success.check_suite;

      return {
        repository: read.success.repository.full_name,
        branches: branchesOf(
          [suite.head_branch, ...suite.pull_requests.map((pr) => pr.head.ref)],
          read.success.repository.default_branch,
        ),
      };
    }

    case WEBHOOK_EVENT.STATUS: {
      const read = readDelivery(StatusDeliverySchema, payload);

      if (Result.isFailure(read)) return undefined;

      return {
        repository: read.success.repository.full_name,
        branches: branchesOf(
          read.success.branches.map((branch) => branch.name),
          read.success.repository.default_branch,
        ),
      };
    }

    default:
      return undefined;
  }
}

type PullRequestsMoved =
  | { readonly named: readonly MovedPullRequest[]; readonly move: PullRequestMove }
  | { readonly branches: readonly string[] };

function pullRequestsMoved(
  event: string,
  payload: UnparsedWireValue,
): PullRequestsMoved | undefined {
  if (PULL_REQUEST_EVENTS.has(event)) {
    const read = readDelivery(PullRequestMovedSchema, payload);

    if (Result.isFailure(read)) return undefined;
    const { number, head } = read.success.pull_request;

    return { named: [{ number, head }], move: PULL_REQUEST_MOVE.OVERVIEW };
  }

  switch (event) {
    case WEBHOOK_EVENT.ISSUE_COMMENT: {
      const read = readDelivery(IssueMovedSchema, payload);

      if (Result.isFailure(read) || read.success.issue.pull_request === undefined) {
        return undefined;
      }

      return { named: [{ number: read.success.issue.number }], move: PULL_REQUEST_MOVE.OVERVIEW };
    }

    case WEBHOOK_EVENT.CHECK_SUITE: {
      const read = readDelivery(CheckSuiteMovedSchema, payload);

      if (Result.isFailure(read)) return undefined;
      const suite = read.success.check_suite;

      if (suite.pull_requests.length === 0) {
        return suite.head_branch === null ? undefined : { branches: [suite.head_branch] };
      }

      return {
        named: suite.pull_requests.map(({ number, head }) => ({ number, head })),
        move: PULL_REQUEST_MOVE.CHECKS,
      };
    }

    case WEBHOOK_EVENT.STATUS: {
      const read = readDelivery(StatusMovedSchema, payload);

      return Result.isFailure(read)
        ? undefined
        : { branches: read.success.branches.map((branch) => branch.name) };
    }

    default:
      return undefined;
  }
}

function noteMoved(repositoryId: number, moved: PullRequestsMoved, at: Date) {
  return "branches" in moved
    ? noteHeadsMoved(repositoryId, moved.branches, at)
    : notePullRequestsMoved(repositoryId, moved.named, at, moved.move);
}

function formerName(payload: UnparsedWireValue): string | undefined {
  const read = readDelivery(RepositoryChangeDeliverySchema, payload);

  if (Result.isFailure(read)) return undefined;
  const { action, repository, changes } = read.success;

  if (action === REPOSITORY_ACTION.RENAMED && changes.repository !== undefined) {
    return `${repository.owner.login}/${changes.repository.name.from}`;
  }

  const from = changes.owner?.from;
  const formerOwner = from?.organization?.login ?? from?.user?.login;

  return action === REPOSITORY_ACTION.TRANSFERRED && formerOwner !== undefined
    ? `${formerOwner}/${repository.name}`
    : undefined;
}

function repositorySighting(
  event: string,
  payload: UnparsedWireValue,
): RepositorySighting | undefined {
  const read = readDelivery(SightedDeliverySchema, payload);

  if (Result.isFailure(read)) return undefined;
  const { id, full_name: fullName, updated_at: updatedAt } = read.success.repository;
  const formerly = event === WEBHOOK_EVENT.REPOSITORY ? formerName(payload) : undefined;

  return { id, fullName, updatedAt, formerly };
}

function installationTarget(
  payload: UnparsedWireValue,
): { readonly installationId: number; readonly status: GitHubInstallationStatus } | undefined {
  const read = readDelivery(InstallationDeliverySchema, payload);

  if (Result.isFailure(read)) return undefined;
  const status = INSTALLATION_ACTION_STATUS.get(read.success.action);

  return status === undefined
    ? undefined
    : { installationId: read.success.installation.id, status };
}

function installationChanged(
  changes: ReadonlyMap<string, ReadonlySet<string>>,
  event: string,
  payload: UnparsedWireValue,
): number | undefined {
  const actions = changes.get(event);

  if (actions === undefined) return undefined;
  const read = readDelivery(InstallationDeliverySchema, payload);

  if (Result.isFailure(read) || !actions.has(read.success.action)) return undefined;

  return read.success.installation.id;
}

function revokedAuthorization(payload: UnparsedWireValue): number | undefined {
  const read = readDelivery(AuthorizationDeliverySchema, payload);

  if (Result.isFailure(read) || read.success.action !== AUTHORIZATION_REVOKED) return undefined;

  return read.success.sender.id;
}

const readAgainOnBranches = /* @__PURE__ */ Effect.fn("web/githubWebhookReadAgain")(function* (
  target: DeliveryTarget,
): Effect.fn.Return<
  number,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  const agents = yield* hostedStoreOrUnavailable(
    listAgentsOnBranches(target.repository, target.branches, MAXIMUM_AGENTS_PER_DELIVERY),
  );

  const landed = yield* Effect.forEach(
    agents,
    ({ userId, agent }) =>
      agentPublished(userId, agent, target.branches).pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning("github webhook: an agent's pull request could not be read again", {
              failure: failure._tag,
            }),
            false,
          ),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );

  return landed.filter(Boolean).length;
});

export interface DeliveryToRead {
  readonly event: string;
  readonly deliveryId: string;
  readonly payload: UnparsedWireValue;
}

interface DeliveryReadCounts {
  readonly read: number;
  readonly told: number;
}

type DeliveryReadServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | SandboxRegistry
  | MentionServices;

const NOTHING_READ: DeliveryReadCounts = { read: 0, told: 0 };

const deliveryNeedsReads = /* @__PURE__ */ Effect.fn("web/githubDeliveryNeedsReads")(function* (
  event: string,
  payload: UnparsedWireValue,
  agentLogin: string | undefined,
  now: number,
): Effect.fn.Return<boolean, never, DatabaseServices> {
  if (
    githubMentionOf(event, payload, agentLogin) !== undefined ||
    deliveryTarget(event, payload) !== undefined
  ) {
    return true;
  }

  const wakes = [
    agentWakeOf(event, payload, now),
    checksCompletedWakeOf(event, payload, now),
  ].filter((wake): wake is AgentWake => wake !== undefined);

  const started = checksStartedOf(event, payload);

  if (wakes.length === 0 && started === undefined) return false;

  return yield* Effect.gen(function* () {
    if (started !== undefined && (yield* checksRunAgain(started))) return true;

    for (const wake of wakes) {
      if (yield* wakeHasAgent(wake)) return true;
    }

    return false;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          "github webhook: could not check if a wake matches an agent; enqueueing anyway",
          { failure: failure._tag },
        ),
        true,
      ),
    ),
  );
});

const deliveryReads = /* @__PURE__ */ Effect.fn("web/githubDeliveryReads")(function* ({
  event,
  deliveryId,
  payload,
}: DeliveryToRead): Effect.fn.Return<DeliveryReadCounts, HostedRefusal, DeliveryReadServices> {
  const agentLogin = yield* Effect.orElseSucceed((yield* GitHubApp).botLogin, () => undefined);
  const mention = githubMentionOf(event, payload, agentLogin);
  const taken = mention === undefined ? false : yield* actOnGitHubMention(mention);
  const target = deliveryTarget(event, payload) ?? checksStartedOf(event, payload);
  const read = target === undefined ? 0 : yield* readAgainOnBranches(target);
  const now = yield* Clock.currentTimeMillis;
  yield* hostedStoreOrUnavailable(reviewRecorded(event, payload, agentLogin, now));

  const wakes = [
    taken ? undefined : agentWakeOf(event, payload, now),
    checksCompletedWakeOf(event, payload, now),
  ];

  const sessionsForAccount: SessionsForAccount = routedSessions;

  const counts = yield* Effect.forEach(wakes, (wake) =>
    wake === undefined
      ? Effect.succeed(0)
      : wakeAgents(sessionsForAccount, wake, deliveryId, agentLogin),
  );

  return { read, told: counts.reduce((sum, count) => sum + count, 0) };
});

const DeliveryMessageSchema = Schema.Struct({
  event: Schema.String,
  deliveryId: Schema.String,
  payload: WireValueSchema,
});

const vercelHand = (delivery: DeliveryToRead) =>
  Effect.tryPromise(() =>
    send(GITHUB_DELIVERY_READ.TOPIC, delivery, {
      idempotencyKey: delivery.deliveryId,
      retentionSeconds: Math.ceil(Duration.toSeconds(GITHUB_DELIVERY_READ.RETAINED)),
    }),
  ).pipe(
    Effect.timeout(GITHUB_DELIVERY_READ.PUBLISH_WAIT),
    Effect.as(NOTHING_READ),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

export interface GitHubDeliveryReadsService {
  readonly hand: (
    delivery: DeliveryToRead,
  ) => Effect.Effect<DeliveryReadCounts, HostedRefusal, DeliveryReadServices>;
}

export const GitHubDeliveryReads = Context.Reference<GitHubDeliveryReadsService>(
  "@repo/service/GitHubDeliveryReads",
  { defaultValue: () => ({ hand: deliveryReads }) },
);

export const githubDeliveryReadsFromEnvironment = Layer.effect(
  GitHubDeliveryReads,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): GitHubDeliveryReadsService => ({
      hand: Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? vercelHand
        : deliveryReads,
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

export function githubDeliveryReadsHandler(
  services: Context.Context<DeliveryReadServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(
          Schema.decodeUnknownEffect(DeliveryMessageSchema)(message),
        );

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a github-delivery-reads message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* deliveryReads(decoded.value).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`a delivery's reads will run again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    GITHUB_DELIVERY_READ.FAILED_AGAIN,
  );
}

const deliveryEndpoint = /* @__PURE__ */ Effect.fn("web/githubWebhookEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest | HostedEnvironment | DeliveryReadServices
  > {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const { githubWebhookSecret } = yield* HostedEnvironment;

    if (githubWebhookSecret === undefined) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    const body = yield* readBodyBytesEffect(MAXIMUM_DELIVERY_BYTES);

    if (!signatureHolds(request, body, githubWebhookSecret)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const event = request.headers[DELIVERY_HEADER.EVENT] ?? "";

    if (event === WEBHOOK_EVENT.PING) return hostedJsonResponse(200, { read: 0 });
    const payload = yield* parseJsonBytes(body);

    if (event === WEBHOOK_EVENT.INSTALLATION || event === WEBHOOK_EVENT.INSTALLATION_REPOSITORIES) {
      const moved = event === WEBHOOK_EVENT.INSTALLATION ? installationTarget(payload) : undefined;

      if (moved !== undefined) {
        yield* hostedStoreOrUnavailable(setInstallationStatus(moved.installationId, moved.status));
      }

      const withdrawn = installationChanged(DRIVE_CHANGE_ACTIONS, event, payload);

      if (withdrawn !== undefined) yield* installationSeedsBuilt(withdrawn);
      const granted = installationChanged(MAC_SEED_CHANGE_ACTIONS, event, payload);

      if (granted !== undefined) yield* installationMacSeedsWarmed(granted);

      return hostedJsonResponse(200, { read: 0 });
    }

    if (event === WEBHOOK_EVENT.APP_AUTHORIZATION) {
      const githubUserId = revokedAuthorization(payload);

      if (githubUserId !== undefined) {
        yield* hostedStoreOrUnavailable(clearRevokedAuthorization(githubUserId));
      }

      return hostedJsonResponse(200, { read: 0 });
    }

    const sighting = repositorySighting(event, payload);

    if (sighting !== undefined) yield* hostedStoreOrUnavailable(noteGitHubRepository(sighting));
    const moved = pullRequestsMoved(event, payload);

    if (sighting !== undefined && moved !== undefined) {
      const at = new Date(yield* Clock.currentTimeMillis);
      yield* hostedStoreOrUnavailable(noteMoved(sighting.id, moved, at));
    }

    if (event === WEBHOOK_EVENT.REPOSITORY) return hostedJsonResponse(200, { read: 0 });
    const agentLogin = yield* Effect.orElseSucceed((yield* GitHubApp).botLogin, () => undefined);

    const queued = yield* cadenceOrUnavailable(
      queueGithubRuns(request.headers[DELIVERY_HEADER.DELIVERY] ?? "", event, payload, agentLogin),
    );

    if (!(yield* deliveryNeedsReads(event, payload, agentLogin, yield* Clock.currentTimeMillis))) {
      return hostedJsonResponse(200, { ...NOTHING_READ, queued });
    }

    const delivery = {
      event,
      deliveryId: request.headers[DELIVERY_HEADER.DELIVERY] ?? "",
      payload,
    };

    const { read, told } = yield* (yield* GitHubDeliveryReads).hand(delivery);

    return hostedJsonResponse(200, { read, queued, told });
  },
);

export function githubWebhookApp(): WebRoutes<DeliveryReadServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, GITHUB_WEBHOOK_PATH, hostedRefusing(deliveryEndpoint())),
    hostedNotFoundRoute,
  );
}
