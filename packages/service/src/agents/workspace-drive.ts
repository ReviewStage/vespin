import { randomUUID } from "node:crypto";
import { memberDb } from "@repo/database/core/scoped-db";
import type { AgentWithoutText } from "@repo/database/models/agent-store";
import {
  type BaseDriveWorkspace,
  workspaceDriveOwner,
} from "@repo/database/models/base-drive-repositories";
import {
  workspaceDriveFailures,
  workspaceDriveRepositories,
} from "@repo/database/models/workspace-drive-repositories";
import { readWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import {
  forgetWorkspaceSeed,
  type WorkspaceSeed,
  workspaceSeedOf,
} from "@repo/database/models/workspace-seeds";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import { Sandbox, SandboxRegistry } from "@repo/sandbox";
import type { SandboxProviderKey, SandboxVcpus } from "@repo/wire";
import { Cause, Clock, Context, Data, Duration, Effect, ErrorReporter, Option } from "effect";
import { FAN_OUT } from "../fan-out.js";
import { GitHubApp } from "../github/github-app.js";
import { afterResponse } from "../http/after-response.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { type GitProxy, sandboxCredentialOf } from "./github-credential.js";
import { forkStartSnapshot, sandboxHome } from "./sandbox-home.js";
import {
  agentSandboxPlacement,
  onProviderSandbox,
  workspaceSandboxProvider,
} from "./sandbox-placement.js";

export const WORKSPACE_DRIVE = {
  BUILDER_PREFIX: "agent-workspace-seed-",
  FAILED_LATELY: Duration.hours(24),
} as const;

export const WORKSPACE_SEED = {
  OPENED_WITHIN: Duration.days(29),
  REBUILT_AFTER: Duration.days(7),
} as const;

const BUILD_FAILED = "fill_failed";

class WorkspaceDriveBroken extends Data.TaggedError("WorkspaceDriveBroken")<{
  readonly workspaceId: string;
  readonly detail: string | undefined;
}> {
  readonly broken = BUILD_FAILED;

  override get message(): string {
    return `a workspace's seed is not whole (${this.broken}), so its agents copy what it misses themselves`;
  }

  override get [ErrorReporter.attributes]() {
    return {
      workspaceId: this.workspaceId,
      broken: this.broken,
      ...(this.detail === undefined ? undefined : { detail: this.detail }),
    };
  }
}

export function reportedBroken(workspaceId: string, detail?: string): Effect.Effect<void> {
  const why = detail === undefined ? "" : ` (${detail})`;

  return Effect.andThen(
    Effect.logError(`a workspace's seed is not whole: ${BUILD_FAILED}${why}`).pipe(
      Effect.annotateLogs({ workspaceId, broken: BUILD_FAILED }),
    ),
    ErrorReporter.report(Cause.fail(new WorkspaceDriveBroken({ workspaceId, detail }))),
  );
}

export function mintedSeedBuilderName(): string {
  return `${WORKSPACE_DRIVE.BUILDER_PREFIX}${randomUUID().replaceAll("-", "")}`;
}

export interface SeedStanding {
  readonly seed: WorkspaceSeed | undefined;
  readonly fresh: boolean;
}

const NO_SEED: SeedStanding = { seed: undefined, fresh: false };

function ageOf(seed: WorkspaceSeed, now: number): Duration.Duration {
  return Duration.millis(now - seed.builtAt.getTime());
}

export const workspaceSeedVcpus = (workspaceId: string) =>
  Effect.flatMap(Sandbox, (api) => readWorkspaceSandboxVcpus(workspaceId, api.defaultVcpus));

const seedStandingAt = (workspaceId: string, vcpus: SandboxVcpus) =>
  Effect.gen(function* () {
    const stored = yield* workspaceSeedOf(workspaceId, yield* sandboxHome);

    if (Option.isNone(stored)) return NO_SEED;
    const base = yield* (yield* AgentImage).base(vcpus);
    const age = ageOf(stored.value, yield* Clock.currentTimeMillis);

    if (
      stored.value.baseSnapshotId !== base.snapshotId ||
      !Duration.isLessThan(age, WORKSPACE_SEED.OPENED_WITHIN)
    ) {
      return NO_SEED;
    }

    return {
      seed: stored.value,
      fresh: Duration.isLessThan(age, WORKSPACE_SEED.REBUILT_AFTER),
    } satisfies SeedStanding;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a workspace's seed was not read: ${failureKind(failure)}`),
        NO_SEED,
      ),
    ),
  );

export const seedStanding = (workspaceId: string) =>
  Effect.flatMap(workspaceSeedVcpus(workspaceId), (vcpus) => seedStandingAt(workspaceId, vcpus));

export const seedGoneForgotten = (workspaceId: string, snapshotId: string) =>
  forgetWorkspaceSeed(workspaceId, snapshotId).pipe(
    Effect.andThen(Effect.logWarning("a workspace's seed was gone; it is built again")),
    Effect.catch((failure) =>
      Effect.logWarning(`a gone workspace seed was not forgotten: ${failureKind(failure)}`),
    ),
  );

export function workspaceFolderOf(fullName: string): string {
  return fullName.toLowerCase();
}

export interface ConnectedRepository {
  readonly fullName: string;
  readonly member: string | undefined;
}

export const connectedRepositories = (workspace: BaseDriveWorkspace) =>
  Effect.gen(function* () {
    const listed = yield* (yield* GitHubApp).workspaceRepositories(workspace.workspaceId);

    const installed: ConnectedRepository[] = Option.getOrElse(listed, () => []).map(
      (repository) => ({ fullName: repository.fullName, member: undefined }),
    );

    const seen = new Set(installed.map((each) => workspaceFolderOf(each.fullName)));

    const added = yield* listWorkspaceTokenRepositories(
      yield* memberDb(workspace.userId),
      workspace.workspaceId,
    );

    const onTokens = added
      .filter((row) => !seen.has(workspaceFolderOf(row.repository)))
      .map((row) => ({ fullName: row.repository, member: row.addedByUserId }));

    return [...installed, ...onTokens];
  });

const workspaceDriveWanted = Effect.fn("web/workspaceDriveWanted")(function* (workspaceId: string) {
  const owner = yield* workspaceDriveOwner(workspaceId);

  if (Option.isNone(owner)) return [];

  return (yield* connectedRepositories(owner.value)).map((each) =>
    workspaceFolderOf(each.fullName),
  );
});

const UNREACHED = "the workspace's GitHub no longer reaches it";

const UNPROXIED = "it is held on a member's token, and the deployment has no git proxy";

export const credentialsOf = <R>(
  workspaceId: string,
  repositories: readonly ConnectedRepository[],
  gitProxy: Effect.Effect<GitProxy | undefined, never, R>,
) =>
  Effect.gen(function* () {
    const app = yield* GitHubApp;
    const proxy = yield* gitProxy;

    const minted = yield* Effect.forEach(
      repositories,
      (each) =>
        app.repositoryReadToken(workspaceId, each.fullName, each.member).pipe(
          Effect.map((read) => {
            if (Option.isNone(read)) return { each, held: undefined, why: UNREACHED };
            const { repository, bearer, access } = read.value;

            const credential = sandboxCredentialOf(
              { token: bearer.token, fullName: repository.fullName, access },
              proxy,
            );

            return credential === undefined
              ? { each, held: undefined, why: UNPROXIED }
              : { each, held: { repository, credential }, why: undefined };
          }),
          Effect.catch((failure) =>
            Effect.succeed({
              each,
              held: undefined,
              why: `GitHub could not be read for it: ${failure._tag}`,
            }),
          ),
        ),
      { concurrency: FAN_OUT.GITHUB },
    );

    return {
      reached: minted.flatMap(({ each, held }) => (held === undefined ? [] : [{ each, ...held }])),
      unreached: minted.flatMap(({ each, why }) => (why === undefined ? [] : [{ each, why }])),
    };
  });

interface WorkspaceDriveBuildsService {
  readonly started: (workspaceId: string, provider: SandboxProviderKey) => Effect.Effect<void>;
}

export const WorkspaceDriveBuilds = Context.Reference<WorkspaceDriveBuildsService>(
  "@repo/service/WorkspaceDriveBuilds",
  {
    defaultValue: () => ({
      started: (workspaceId, provider) =>
        Effect.logDebug("a workspace's seed is built only on a Vercel deployment").pipe(
          Effect.annotateLogs({ workspaceId, provider }),
        ),
    }),
  },
);

export const workspaceDriveBuildStarted = (workspaceId: string) =>
  Effect.flatMap(WorkspaceDriveBuilds, (builds) =>
    afterResponse(
      "a workspace's seed build",
      Effect.flatMap(workspaceSandboxProvider(workspaceId), (provider) =>
        builds.started(workspaceId, provider),
      ).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`a workspace's seed build was not asked for: ${failure.message}`),
        ),
      ),
    ),
  );

const driveMissesAny = (workspaceId: string) =>
  Effect.gen(function* () {
    const since = new Date(
      (yield* Clock.currentTimeMillis) - Duration.toMillis(WORKSPACE_DRIVE.FAILED_LATELY),
    );

    const standing = yield* seedStanding(workspaceId);
    const home = yield* sandboxHome;

    const held = new Set(
      standing.fresh ? yield* workspaceDriveRepositories(workspaceId, home) : [],
    );

    const failed = new Set(
      (yield* workspaceDriveFailures(workspaceId, home, since)).map((each) => each.repository),
    );

    const wanted = yield* workspaceDriveWanted(workspaceId);

    return wanted.some((folder) => !held.has(folder) && !failed.has(folder));
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`a workspace's seed was not compared: ${failure._tag}`), false),
    ),
  );

const launchDriveBuilt = Effect.fn("web/launchDriveBuilt")(function* (
  workspaceId: string,
  provider: SandboxProviderKey,
) {
  const app = yield* Effect.serviceOption(GitHubApp);

  if (Option.isNone(app)) return;
  yield* afterResponse(
    "a launch's workspace seed build",
    Effect.gen(function* () {
      if (!(yield* driveMissesAny(workspaceId))) return;
      yield* (yield* WorkspaceDriveBuilds).started(workspaceId, provider);
    }).pipe(
      Effect.provideService(GitHubApp, app.value),
      (missed) => onProviderSandbox(provider, missed),
      Effect.catch((failure) =>
        Effect.logWarning(`a launch's seed build was not asked for: ${failure.message}`),
      ),
    ),
  );
});

export const startedTurnDriveBuilt = Effect.fn("web/startedTurnDriveBuilt")(function* (
  agent: AgentWithoutText,
) {
  if (agent.machine === AGENT_MACHINE.DEVICE) return;
  const { namespace } = yield* SandboxRegistry;

  const placement = yield* Effect.option(
    agentSandboxPlacement(agent.id).pipe(
      Effect.tapError((failure) =>
        Effect.logWarning(`a launch's seed build was not asked for: ${failure.message}`),
      ),
    ),
  );

  if (Option.isNone(placement)) return;

  const workspaceProvider = yield* Effect.option(
    workspaceSandboxProvider(agent.organizationId).pipe(
      Effect.tapError((failure) =>
        Effect.logWarning(`a launch's seed build was not asked for: ${failure.message}`),
      ),
    ),
  );

  if (Option.isNone(workspaceProvider) || workspaceProvider.value !== placement.value.provider) {
    return;
  }

  const home = { provider: placement.value.provider, namespace };

  if (forkStartSnapshot(agent.startedFrom, home) !== undefined) return;
  yield* launchDriveBuilt(agent.organizationId, placement.value.provider);
});
