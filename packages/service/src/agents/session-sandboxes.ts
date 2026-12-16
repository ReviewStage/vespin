import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentSandboxRelease,
  type AgentSandboxReleaseBounds,
  agentSandboxRelease,
  markAgentSandboxReleasing,
  recordAgentSandboxesUnused,
  recordAgentSandboxReleasesAttempted,
  releasableAgentSandboxes,
  settleAgentSandboxRelease,
  settleDeletedHostSandboxReleases,
} from "@repo/database/models/agent-sandboxes";
import {
  forgetSessionSandboxDrainingProvider,
  instanceSessionOf,
  instanceSnapshotOf,
  snapshotStillNeeded,
} from "@repo/database/models/agent-session-sandboxes";
import type { Agent } from "@repo/database/models/agent-store";
import {
  deferSandboxReleaseTombstone,
  dropSandboxReleaseTombstone,
  dueSandboxReleaseTombstones,
  type SandboxReleaseTombstone,
} from "@repo/database/models/sandbox-release-tombstones";
import { withSessionClaim } from "@repo/database/models/session-claims";
import { hasOpenTurn } from "@repo/database/models/turn-state";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { causeKind, failureKind } from "@repo/runtime/effect";
import {
  isSandboxError,
  type SandboxError,
  SandboxRegistry,
  type SandboxRegistryService,
  type SandboxService,
} from "@repo/sandbox";
import { send } from "@vercel/queue";
import {
  Array as Arr,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Ref,
  Result,
  Schema,
} from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { afterResponse } from "../http/after-response.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { holdingRunnerIfFree } from "./coder-host/runner-lease.js";
import { discardedOrLogged } from "./device-discard.js";
import { drivesReleased } from "./drive-era.js";
import { homeOf } from "./sandbox-home.js";
import { agentPlacedSandbox } from "./sandbox-placement.js";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";

const ARCHIVE_DELETE = {
  TIMEOUT: Duration.seconds(15),
  DRIVES_TIMEOUT: Duration.minutes(2),
  CONCURRENCY: 5,
} as const;

export interface SessionSandbox {
  readonly sessionId: string;
  readonly provider: string;
  readonly instanceId: string | undefined;
  readonly savedAs?: string | undefined;
}

export interface SessionSandboxesService {
  readonly deleteFor: (session: SessionSandbox) => Effect.Effect<number, SandboxError>;
}

export class SessionSandboxes extends Context.Service<SessionSandboxes, SessionSandboxesService>()(
  "SessionSandboxes",
) {}

const SKIPPED = "a sandbox's provider is not one this deployment runs, so it is left standing";

const providerOpened = <A, E, R>(
  registry: SandboxRegistryService,
  provider: string,
  use: (api: SandboxService) => Effect.Effect<A, E, R>,
  skipped: A,
) => {
  const known = registry.cloudProviders.find((each) => each === provider);

  return known === undefined
    ? Effect.as(Effect.logWarning(SKIPPED).pipe(Effect.annotateLogs({ provider })), skipped)
    : Effect.flatMap(registry.cloud(known), use);
};

function sessionSandboxesOver(registry: SandboxRegistryService): SessionSandboxesService {
  return {
    deleteFor: ({ provider, instanceId, savedAs }) =>
      providerOpened(
        registry,
        provider,
        (api) =>
          Effect.gen(function* () {
            const boxDeleted = yield* Effect.exit(
              instanceId === undefined ? Effect.void : api.delete(instanceId),
            );

            if (savedAs !== undefined) yield* api.deleteSnapshot(savedAs);
            yield* boxDeleted;

            return instanceId === undefined ? 0 : 1;
          }),
        0,
      ),
  };
}

export const sessionSandboxesLayer: Layer.Layer<SessionSandboxes, never, SandboxRegistry> =
  Layer.effect(SessionSandboxes, Effect.map(SandboxRegistry, sessionSandboxesOver));

export interface SandboxDeleteReach {
  readonly sessionSandboxes: Layer.Layer<SessionSandboxes, never, SandboxRegistry>;
  readonly keepAwake: <R>(work: Effect.Effect<void, never, R>) => Effect.Effect<void, never, R>;
}

export const deploymentSandboxDeletes: SandboxDeleteReach = {
  sessionSandboxes: sessionSandboxesLayer,
  keepAwake: (work) => afterResponse("an archived agent's sandbox work", work),
};

function describeDeleteFailure(failure: {
  readonly _tag: string;
  readonly message?: string;
}): string {
  return isSandboxError(failure) ? failure.message : failure._tag;
}

export const archivedInBackground = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SandboxDeleteReach,
  agents: ReadonlyArray<Pick<Agent, "id" | "userId">>,
) {
  yield* reach.keepAwake(
    Effect.forEach(agents, discardedOrLogged, {
      concurrency: ARCHIVE_DELETE.CONCURRENCY,
      discard: true,
    }),
  );
});

export interface WorkspaceSeedLeft {
  readonly provider: string;
  readonly snapshotId: string;
}

const seedPartDeleted = <E extends { readonly _tag: string }, R>(
  deleted: Effect.Effect<void, E, R>,
) =>
  deleted.pipe(
    Effect.timeout(ARCHIVE_DELETE.TIMEOUT),
    Effect.catch((failure) =>
      Effect.logWarning(
        `a deleted workspace's seed was not deleted: ${describeDeleteFailure(failure)}`,
      ),
    ),
  );

const seedDeleted = (seed: WorkspaceSeedLeft) =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    seedPartDeleted(
      providerOpened(
        registry,
        seed.provider,
        (api) => api.deleteSnapshot(seed.snapshotId),
        undefined,
      ),
    ),
  );

export interface WorkspaceDrivesLeft {
  readonly provider: string;
  readonly names: readonly string[];
}

const workspaceDrivesDeleted = (drives: WorkspaceDrivesLeft) =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    providerOpened(
      registry,
      drives.provider,
      (api) => drivesReleased(api, drives.names),
      undefined,
    ),
  ).pipe(
    Effect.timeout(ARCHIVE_DELETE.DRIVES_TIMEOUT),
    Effect.catch((failure) =>
      Effect.logWarning(
        `a deleted workspace's drives were not deleted: ${describeDeleteFailure(failure)}`,
      ),
    ),
  );

export const deletedWithWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SandboxDeleteReach,
  sessions: readonly SessionSandbox[],
  seeds: readonly WorkspaceSeedLeft[],
  drives: WorkspaceDrivesLeft,
) {
  const deleteSession = (session: SessionSandbox) =>
    withSessionClaim(
      session.sessionId,
      SessionSandboxes.use((sandboxes) => sandboxes.deleteFor(session)),
      Duration.zero,
    ).pipe(
      Effect.catchTag("SessionClaimBusy", () => Effect.succeed(0)),
      Effect.provide(reach.sessionSandboxes),
      Effect.timeout(ARCHIVE_DELETE.TIMEOUT),
      Effect.catch((failure) =>
        Effect.logWarning(
          `a deleted workspace's agent's sandbox was not deleted: ${describeDeleteFailure(failure)}`,
        ),
      ),
    );

  const deleteSeeds = Effect.forEach(seeds, seedDeleted, { discard: true });

  yield* reach.keepAwake(
    Effect.all(
      [
        Effect.andThen(
          Effect.forEach(sessions, deleteSession, {
            concurrency: ARCHIVE_DELETE.CONCURRENCY,
            discard: true,
          }),
          workspaceDrivesDeleted(drives),
        ),
        deleteSeeds,
      ],
      { concurrency: 2, discard: true },
    ),
  );
});

const SANDBOX_RELEASE_OUTCOME = {
  RELEASED: "released",
  USED_SINCE: "used-since",
  NOT_RELEASING: "not-releasing",
  SKIPPED: "skipped",
} as const;

type SandboxReleaseOutcome = (typeof SANDBOX_RELEASE_OUTCOME)[keyof typeof SANDBOX_RELEASE_OUTCOME];

export interface SandboxReleaseSweep {
  readonly due: number;
  readonly published: number;
}

interface SandboxReleasesService {
  readonly publish: (
    sandboxName: string,
  ) => Effect.Effect<void, never, DatabaseServices | SandboxRegistry>;
}

const releaseMessageSchema = Schema.Struct({ sandboxName: Schema.String });

function unusedSince(now: number): Date {
  return new Date(now - Duration.toMillis(SANDBOX_RELEASE.UNUSED_FOR));
}

function releaseBounds(now: number): AgentSandboxReleaseBounds {
  return {
    usedBy: unusedSince(now),
    archivedBy: new Date(now - Duration.toMillis(SANDBOX_RELEASE.ARCHIVED_FOR)),
  };
}

function sandboxReleaseDue(
  row: Pick<AgentSandboxRelease, "usedAt" | "archivedAt">,
  now: number,
  turnOpen: boolean,
): boolean {
  const { usedBy, archivedBy } = releaseBounds(now);

  const archivedLongEnough =
    row.archivedAt !== null && row.archivedAt.getTime() <= archivedBy.getTime();

  const releasableBy = archivedLongEnough ? archivedBy : usedBy;

  return !turnOpen && row.usedAt.getTime() <= releasableBy.getTime();
}

export const releasedAtNextSweep = (
  agentId: string,
  now: number,
): Effect.Effect<void, never, DatabaseServices> =>
  recordAgentSandboxesUnused(agentId, unusedSince(now)).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `an archived run agent's sandbox was not marked for release: ${failureKind(failure)}`,
      ),
    ),
  );

const deletedIfStillDue = (
  api: SandboxService,
  sandboxName: string,
  session: Option.Option<string>,
) =>
  Effect.gen(function* () {
    const row = yield* agentSandboxRelease(sandboxName);

    if (Option.isNone(row) || row.value.state !== AGENT_SANDBOX_STATE.RELEASING) {
      return SANDBOX_RELEASE_OUTCOME.NOT_RELEASING;
    }

    const turnOpen = yield* hasOpenTurn(row.value.conversationId);

    if (!sandboxReleaseDue(row.value, yield* Clock.currentTimeMillis, turnOpen)) {
      yield* settleAgentSandboxRelease(sandboxName, AGENT_SANDBOX_STATE.LIVE);

      return SANDBOX_RELEASE_OUTCOME.USED_SINCE;
    }

    yield* api.delete(sandboxName).pipe(Effect.timeout(SANDBOX_RELEASE.DELETE_TIMEOUT));

    if (Option.isSome(session)) {
      const saved = yield* instanceSnapshotOf(homeOf(api), row.value.agentId, sandboxName);

      if (
        Option.isSome(saved) &&
        !(yield* snapshotStillNeeded(api.provider, saved.value.snapshotId, session.value))
      ) {
        yield* api.deleteSnapshot(saved.value.snapshotId);
      }

      yield* forgetSessionSandboxDrainingProvider(row.value.agentId, session.value, sandboxName);
    }

    yield* settleAgentSandboxRelease(sandboxName, AGENT_SANDBOX_STATE.RELEASED);

    return SANDBOX_RELEASE_OUTCOME.RELEASED;
  });

const releasedHolding = (sandboxName: string) =>
  Effect.gen(function* () {
    const row = yield* agentSandboxRelease(sandboxName);

    if (Option.isNone(row) || row.value.state !== AGENT_SANDBOX_STATE.RELEASING) {
      return SANDBOX_RELEASE_OUTCOME.NOT_RELEASING;
    }

    const placed = yield* Effect.result(agentPlacedSandbox(row.value.agentId));

    if (Result.isFailure(placed)) {
      if (placed.failure.retryable) return yield* placed.failure;
      yield* Effect.logWarning(`${SKIPPED}: ${placed.failure.message}`);
      yield* settleAgentSandboxRelease(sandboxName, AGENT_SANDBOX_STATE.LIVE);

      return SANDBOX_RELEASE_OUTCOME.SKIPPED;
    }

    const api = placed.success;
    const session = yield* instanceSessionOf(homeOf(api), row.value.agentId, sandboxName);
    const deleted = deletedIfStillDue(api, sandboxName, session);

    return yield* Option.isSome(session)
      ? withSessionClaim(session.value, deleted, Duration.zero)
      : deleted;
  });

const consumeSandboxRelease = /* @__PURE__ */ Effect.fn("web/consumeSandboxRelease")(
  function* (
    sandboxName: string,
  ): Effect.fn.Return<SandboxReleaseOutcome, unknown, DatabaseServices | SandboxRegistry> {
    const outcome: SandboxReleaseOutcome = yield* Effect.gen(function* () {
      const row = yield* agentSandboxRelease(sandboxName);

      if (Option.isNone(row) || row.value.state !== AGENT_SANDBOX_STATE.RELEASING) {
        return SANDBOX_RELEASE_OUTCOME.NOT_RELEASING;
      }

      const held = yield* holdingRunnerIfFree(row.value.agentId, releasedHolding(sandboxName));

      if (Option.isSome(held)) return held.value;
      yield* settleAgentSandboxRelease(sandboxName, AGENT_SANDBOX_STATE.LIVE);

      return SANDBOX_RELEASE_OUTCOME.USED_SINCE;
    });

    yield* Effect.logInfo(`an unused sandbox's release ended: ${outcome}`);

    return outcome;
  },
  (effect, sandboxName) =>
    effect.pipe(
      Effect.tapCause((cause) =>
        Effect.logWarning(
          `an unused sandbox's release failed and will come again: ${causeKind(cause)}`,
        ),
      ),
      Effect.annotateLogs({ sandboxName }),
    ),
);

export const releaseUnusedSandboxes = /* @__PURE__ */ Effect.fn("web/releaseUnusedSandboxes")(
  function* (
    now: number,
  ): Effect.fn.Return<SandboxReleaseSweep, unknown, DatabaseServices | SandboxRegistry> {
    const releases = yield* SandboxReleases;
    const registry = yield* SandboxRegistry;
    const bounds = releaseBounds(now);
    const seenSince = new Date(now - MAC_PRESENCE.FRESH_MS);
    const settled = yield* settleDeletedHostSandboxReleases(bounds, SANDBOX_RELEASE.SWEEP_LIMIT);

    const rows = yield* releasableAgentSandboxes(
      { namespace: registry.namespace, providers: registry.cloudProviders },
      bounds,
      SANDBOX_RELEASE.SWEEP_LIMIT,
      seenSince,
    );

    const sent = yield* Effect.forEach(
      rows,
      ({ sandboxName, state }) =>
        Effect.gen(function* () {
          if (
            state === AGENT_SANDBOX_STATE.LIVE &&
            !(yield* markAgentSandboxReleasing(sandboxName, bounds))
          ) {
            return Option.none<string>();
          }

          yield* releases.publish(sandboxName);

          return Option.some(sandboxName);
        }),
      { concurrency: SANDBOX_RELEASE.PUBLISH_CONCURRENCY },
    );

    const published = Arr.getSomes(sent);
    yield* recordAgentSandboxReleasesAttempted(published, new Date(now));

    if (rows.length > 0 || settled > 0) {
      yield* Effect.logInfo(
        `${published.length} unused sandboxes' releases published of ${rows.length} read, ${settled} host VMs already deleted settled`,
      );
    }

    return { due: rows.length, published: published.length };
  },
);

const tombstoneEmptied = (api: SandboxService, tombstone: SandboxReleaseTombstone) =>
  Effect.gen(function* () {
    if (tombstone.instanceId !== null) yield* api.delete(tombstone.instanceId);

    if (
      tombstone.snapshotId !== null &&
      !(yield* snapshotStillNeeded(api.provider, tombstone.snapshotId))
    ) {
      yield* api.deleteSnapshot(tombstone.snapshotId);
    }

    yield* dropSandboxReleaseTombstone(tombstone.id);
  });

const tombstoneDeferred = (tombstone: SandboxReleaseTombstone, now: number, kind: string) =>
  Effect.andThen(
    Effect.logWarning(`a deleted agent's sandbox was not released and will come again: ${kind}`),
    deferSandboxReleaseTombstone(
      tombstone.id,
      new Date(now + Duration.toMillis(SANDBOX_RELEASE.DELETED_RETRY)),
    ),
  );

const tombstoneReleased = (
  registry: SandboxRegistryService,
  tombstone: SandboxReleaseTombstone,
  now: number,
) =>
  providerOpened(
    registry,
    tombstone.provider,
    (api) =>
      Effect.as(tombstoneEmptied(api, tombstone), true).pipe(
        Effect.timeout(SANDBOX_RELEASE.DELETE_TIMEOUT),
      ),
    false,
  ).pipe(
    Effect.catch((failure) =>
      Effect.as(tombstoneDeferred(tombstone, now, failureKind(failure)), false),
    ),
  );

interface TombstoneBatch {
  readonly sessionId: string | null;
  readonly tombstones: readonly SandboxReleaseTombstone[];
}

const tombstoneBatches = (due: readonly SandboxReleaseTombstone[]): readonly TombstoneBatch[] => {
  const bySession = new Map<string, SandboxReleaseTombstone[]>();
  const batches: TombstoneBatch[] = [];

  for (const tombstone of due) {
    if (tombstone.sessionId === null) {
      batches.push({ sessionId: null, tombstones: [tombstone] });
      continue;
    }

    const held = bySession.get(tombstone.sessionId);

    if (held !== undefined) {
      held.push(tombstone);
      continue;
    }

    const tombstones = [tombstone];
    bySession.set(tombstone.sessionId, tombstones);
    batches.push({ sessionId: tombstone.sessionId, tombstones });
  }

  return batches;
};

const batchReleased = (
  registry: SandboxRegistryService,
  batch: TombstoneBatch,
  now: number,
  released: Ref.Ref<number>,
) => {
  const drained = Effect.forEach(
    batch.tombstones,
    (tombstone) =>
      Effect.flatMap(tombstoneReleased(registry, tombstone, now), (done) =>
        done ? Ref.update(released, (count) => count + 1) : Effect.void,
      ),
    { discard: true },
  );

  return batch.sessionId === null
    ? drained
    : withSessionClaim(batch.sessionId, drained, Duration.zero).pipe(
        Effect.catchTag("SessionClaimBusy", () => Effect.void),
        Effect.catch((failure) =>
          Effect.forEach(
            batch.tombstones,
            (tombstone) => tombstoneDeferred(tombstone, now, failureKind(failure)),
            { discard: true },
          ).pipe(Effect.ignore),
        ),
      );
};

export const releaseDeletedSandboxes = /* @__PURE__ */ Effect.fn("web/releaseDeletedSandboxes")(
  function* (now: number): Effect.fn.Return<number, unknown, DatabaseServices | SandboxRegistry> {
    const registry = yield* SandboxRegistry;

    const due = yield* dueSandboxReleaseTombstones(
      { namespace: registry.namespace, providers: registry.cloudProviders },
      new Date(now),
      SANDBOX_RELEASE.SWEEP_LIMIT,
    );

    const released = yield* Ref.make(0);

    const all = Effect.forEach(
      tombstoneBatches(due),
      (batch) => batchReleased(registry, batch, now, released),
      { concurrency: SANDBOX_RELEASE.DELETED_CONCURRENCY, discard: true },
    );

    if (Option.isNone(yield* Effect.timeoutOption(all, SANDBOX_RELEASE.DELETED_BUDGET))) {
      yield* Effect.logWarning(
        "deleted agents' sandbox releases outlasted the sweep's budget and will come again",
      );
    }

    return yield* Ref.get(released);
  },
);

const vercelRelease = (sandboxName: string) =>
  Effect.tryPromise(() =>
    send(
      SANDBOX_RELEASE.TOPIC,
      { sandboxName },
      {
        idempotencyKey: sandboxName,
        retentionSeconds: Math.ceil(Duration.toSeconds(SANDBOX_RELEASE.RETENTION)),
      },
    ),
  ).pipe(
    Effect.timeoutOption(SANDBOX_RELEASE.PUBLISH_WAIT),
    Effect.flatMap((sent) =>
      Option.isSome(sent)
        ? Effect.void
        : Effect.logWarning("an unused sandbox's release publish outlasted its bound"),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`an unused sandbox's release was not published: ${failureKind(failure)}`),
    ),
    Effect.annotateLogs({ sandboxName }),
  );

const inProcessRelease = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices | SandboxRegistry> =>
  Effect.asVoid(consumeSandboxRelease(sandboxName).pipe(Effect.ignore));

const SandboxReleases = Context.Reference<SandboxReleasesService>("@repo/service/SandboxReleases", {
  defaultValue: () => ({ publish: inProcessRelease }),
});

export const sandboxReleasesFromEnvironment = Layer.effect(
  SandboxReleases,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): SandboxReleasesService => ({
      publish: Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? vercelRelease
        : inProcessRelease,
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

export function sandboxReleasesHandler(
  services: Context.Context<DatabaseServices | SandboxRegistry>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(
          Schema.decodeUnknownEffect(releaseMessageSchema)(message),
        );

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a sandbox-releases message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeSandboxRelease(decoded.value.sandboxName);

        return QUEUE_ACKNOWLEDGED;
      }),
    SANDBOX_RELEASE.FAILED_AGAIN,
  );
}
