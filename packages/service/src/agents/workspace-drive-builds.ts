import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { workspaceDriveOwner } from "@repo/database/models/base-drive-repositories";
import {
  unusedWorkspaceDriveRepositories,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { Sandbox } from "@repo/sandbox";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import type { HttpClient } from "effect/http";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { GitHubApp } from "../github/github-app.js";
import { afterResponse } from "../http/after-response.js";
import { QUEUE_ACKNOWLEDGED, type QueueAnswer, queueConsumer } from "../queues/queue-consumer.js";
import {
  brokenDetail,
  cutOffWithProgress,
  DRIVE_BROKEN,
  fillWorkspaceDrive,
  pruneWorkspaceDriveTo,
  reportedBroken,
  WorkspaceDriveFills,
  workspaceDriveWanted,
} from "./workspace-drive.js";
import { WORKSPACE_DRIVE_BUILD } from "./workspace-drive-build-bounds.js";

export type WorkspaceDriveBuildServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | Sandbox;

/**
 * A drive message's kind: a fill of every repository the workspace connects,
 * or a cleanup of those unused. Note that a build, which an earlier build
 * published for the boots it held, is consumed as a fill, since no boot
 * waits on the drive any more.
 */
const WORKSPACE_DRIVE_MESSAGE = { BUILD: "build", FILL: "fill", CLEANUP: "cleanup" } as const;

const buildMessageSchema = Schema.Struct({
  workspaceId: Schema.String,
  kind: Schema.optionalKey(Schema.Literals(Object.values(WORKSPACE_DRIVE_MESSAGE))),
});

type WorkspaceDriveMessage = typeof buildMessageSchema.Type;

const decodeBuildMessage = Schema.decodeUnknownEffect(buildMessageSchema);

interface WorkspaceDriveBuildsService {
  readonly publish: (
    message: WorkspaceDriveMessage,
  ) => Effect.Effect<void, never, WorkspaceDriveBuildServices>;
}

const BUILD = { DONE: "done", BUSY: "busy" } as const;

type Build = (typeof BUILD)[keyof typeof BUILD];

const filledWith = (workspaceId: string, missing: readonly string[]) =>
  Effect.gen(function* () {
    const fills = yield* Effect.serviceOption(WorkspaceDriveFills);
    const owner = yield* workspaceDriveOwner(workspaceId);

    if (Option.isNone(fills) || Option.isNone(owner)) return BUILD.DONE;
    const { run, image } = fills.value;

    return yield* Effect.flatMap(image, (reference) =>
      fillWorkspaceDrive(run, reference, owner.value, missing),
    ).pipe(
      Effect.map((landed): Build => (landed === false ? BUILD.BUSY : BUILD.DONE)),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.as(
              Effect.andThen(
                reportedBroken(workspaceId, DRIVE_BROKEN.FILL_FAILED, brokenDetail(cause)),
                cutOffWithProgress(cause) ? fillContinued(workspaceId) : Effect.void,
              ),
              BUILD.DONE,
            ),
      ),
    );
  });

/**
 * Another round of a fill cut off at its deadline having landed some of its
 * repositories, published afresh: each round keeps what it cloned, so a
 * workspace whose repositories take longer than one round to clone is
 * filled whole over several, and a round that lands nothing ends them.
 */
const fillContinued = (workspaceId: string) =>
  Effect.andThen(
    Effect.logInfo(
      "a workspace's drive fill was cut off with progress; another round fills the rest",
    ),
    workspaceDriveBuildPublished(workspaceId),
  );

/**
 * A workspace's drive fill: every repository the workspace connects that
 * the drive does not hold, cloned onto it. Note that a listing GitHub would
 * not answer fills nothing, said in the log, and the next launch asks again.
 */
const consumeWorkspaceDriveFill = (
  workspaceId: string,
): Effect.Effect<QueueAnswer, unknown, WorkspaceDriveBuildServices> =>
  Effect.gen(function* () {
    const held = new Set(yield* workspaceDriveRepositories(workspaceId));

    const wanted = yield* workspaceDriveWanted(workspaceId).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.failCause(cause)
          : Effect.as(
              Effect.logWarning(
                `a workspace's repositories were not read for its drive: ${causeKind(cause)}`,
              ),
              [],
            ),
      ),
    );

    const missing = wanted.filter((repository) => !held.has(repository));

    if (missing.length > 0 && (yield* filledWith(workspaceId, missing)) === BUILD.BUSY) {
      return { acknowledged: false, again: WORKSPACE_DRIVE_BUILD.FILLING_AGAIN };
    }

    yield* Effect.logInfo(`a workspace's drive fill found ${missing.length} repositories missing`);

    return QUEUE_ACKNOWLEDGED;
  }).pipe(Effect.withSpan("web/consumeWorkspaceDriveFill"), Effect.annotateLogs({ workspaceId }));

const UNUSED_AFTER = Duration.days(30);

export const unusedSince = Effect.map(
  Clock.currentTimeMillis,
  (now) => new Date(now - Duration.toMillis(UNUSED_AFTER)),
);

const consumeWorkspaceDriveCleanup = (
  workspaceId: string,
): Effect.Effect<QueueAnswer, unknown, WorkspaceDriveBuildServices> =>
  Effect.gen(function* () {
    const fills = yield* Effect.serviceOption(WorkspaceDriveFills);
    const owner = yield* workspaceDriveOwner(workspaceId);

    if (Option.isNone(fills) || Option.isNone(owner)) return QUEUE_ACKNOWLEDGED;
    const unused = yield* unusedWorkspaceDriveRepositories(yield* unusedSince, workspaceId);
    const dropped = new Set(unused.flatMap((each) => each.repositories));

    if (dropped.size === 0) return QUEUE_ACKNOWLEDGED;
    const recorded = yield* workspaceDriveRepositories(workspaceId);
    const keep = recorded.filter((repository) => !dropped.has(repository));
    const { run, image } = fills.value;
    const pruned = yield* pruneWorkspaceDriveTo(run, yield* image, owner.value, keep);

    if (!pruned) return { acknowledged: false, again: WORKSPACE_DRIVE_BUILD.FILLING_AGAIN };
    yield* Effect.logInfo(`a workspace's drive cleanup dropped ${dropped.size} repositories`);

    return QUEUE_ACKNOWLEDGED;
  }).pipe(
    Effect.withSpan("web/consumeWorkspaceDriveCleanup"),
    Effect.annotateLogs({ workspaceId }),
  );

const consumeWorkspaceDriveMessage = (message: WorkspaceDriveMessage) =>
  message.kind === WORKSPACE_DRIVE_MESSAGE.CLEANUP
    ? consumeWorkspaceDriveCleanup(message.workspaceId)
    : consumeWorkspaceDriveFill(message.workspaceId);

const vercelPublish = (message: WorkspaceDriveMessage) =>
  Effect.tryPromise(() =>
    send(WORKSPACE_DRIVE_BUILD.TOPIC, message, {
      retentionSeconds: Math.ceil(Duration.toSeconds(WORKSPACE_DRIVE_BUILD.RETENTION)),
    }),
  ).pipe(
    Effect.timeoutOption(WORKSPACE_DRIVE_BUILD.PUBLISH_WAIT),
    Effect.flatMap((sent) =>
      Option.isSome(sent)
        ? Effect.void
        : Effect.logWarning("a workspace's drive build's publish outlasted its bound"),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`a workspace's drive build was not published: ${failureKind(failure)}`),
    ),
    Effect.annotateLogs({ workspaceId: message.workspaceId }),
  );

const deliveredInProcess = (message: WorkspaceDriveMessage) =>
  Effect.gen(function* () {
    const until =
      (yield* Clock.currentTimeMillis) + Duration.toMillis(WORKSPACE_DRIVE_BUILD.RETENTION);

    while (true) {
      const answer = yield* consumeWorkspaceDriveMessage(message).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(
                  `a workspace's drive build will be delivered again: ${causeKind(cause)}`,
                ),
                { acknowledged: false, again: WORKSPACE_DRIVE_BUILD.FAILED_AGAIN } as const,
              ),
        ),
      );

      if (answer.acknowledged) return;
      yield* Effect.sleep(answer.again);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  });

const inProcessPublish = (
  message: WorkspaceDriveMessage,
): Effect.Effect<void, never, WorkspaceDriveBuildServices> =>
  Effect.gen(function* () {
    const services = yield* Effect.context<WorkspaceDriveBuildServices>();
    yield* Effect.forkDetach(deliveredInProcess(message).pipe(Effect.provideContext(services)));
  });

const WorkspaceDriveBuilds = Context.Reference<WorkspaceDriveBuildsService>(
  "@repo/service/WorkspaceDriveBuilds",
  { defaultValue: () => ({ publish: inProcessPublish }) },
);

export const workspaceDriveBuildsFromEnvironment = Layer.effect(
  WorkspaceDriveBuilds,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): WorkspaceDriveBuildsService => ({
      publish: Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? vercelPublish
        : inProcessPublish,
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

/** A workspace's drive fill published: every repository the workspace connects that the drive misses. */
const workspaceDriveBuildPublished = (workspaceId: string) =>
  Effect.flatMap(WorkspaceDriveBuilds, (builds) =>
    builds.publish({ workspaceId, kind: WORKSPACE_DRIVE_MESSAGE.FILL }),
  );

/**
 * Whether the workspace's drive misses a repository the workspace connects,
 * read as GitHub lists them now; never where they could not be read.
 */
const driveMissesAny = (workspaceId: string) =>
  Effect.gen(function* () {
    const held = yield* workspaceDriveRepositories(workspaceId);
    const wanted = yield* workspaceDriveWanted(workspaceId);

    return wanted.some((folder) => !held.includes(folder));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`a workspace's drive was not compared: ${failure._tag}`), false),
    ),
  );

/**
 * A cloud agent's launch opening a sandbox of its own: its workspace's drive
 * filled, past the answer, with every repository the workspace connects that
 * the drive does not hold yet, so a later launch forks them on disk. Note
 * that every launch asks, a coding agent's as a Manager's, so a workspace
 * whose fill failed or was never published is filled at its next launch;
 * and that no launch waits for the fill, which clones every repository and
 * may run for minutes: it opens at once on the drive where it is ready, and
 * on its own drive while the drive fills, cloning its own repository there.
 * Nothing where the runtime fills no drives (`WorkspaceDriveFills`) or
 * offers no GitHub App to list the workspace's repositories with.
 */
export const launchDriveFilled = Effect.fn("web/launchDriveFilled")(function* (agent: Agent) {
  const fills = yield* Effect.serviceOption(WorkspaceDriveFills);
  const app = yield* Effect.serviceOption(GitHubApp);

  if (Option.isNone(fills) || Option.isNone(app)) return;
  yield* afterResponse(
    "a launch's workspace drive fill",
    Effect.gen(function* () {
      if (yield* driveMissesAny(agent.organizationId)) {
        yield* workspaceDriveBuildPublished(agent.organizationId);
      }
    }).pipe(Effect.provideService(GitHubApp, app.value)),
  );
});

export const workspaceDriveCleanupPublished = (workspaceId: string) =>
  Effect.flatMap(WorkspaceDriveBuilds, (builds) =>
    builds.publish({ workspaceId, kind: WORKSPACE_DRIVE_MESSAGE.CLEANUP }),
  );

export function workspaceDriveBuildsHandler(
  services: Context.Context<WorkspaceDriveBuildServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(decodeBuildMessage(message));

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a workspace-drive-builds message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        return yield* consumeWorkspaceDriveMessage(decoded.value).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(
              `a workspace's drive build will be delivered again: ${causeKind(cause)}`,
            ),
          ),
        );
      }),
    WORKSPACE_DRIVE_BUILD.FAILED_AGAIN,
  );
}
