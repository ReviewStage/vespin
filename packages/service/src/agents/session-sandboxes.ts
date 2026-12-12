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
  forgetSessionSnapshot,
  instanceSnapshotOf,
} from "@repo/database/models/agent-session-sandboxes";
import type { Agent } from "@repo/database/models/agent-store";
import { hasOpenTurn } from "@repo/database/models/turn-state";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import { MAC_PRESENCE } from "@repo/features/agent-wire";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { isSandboxError, Sandbox, type SandboxError, type SandboxService } from "@repo/sandbox";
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
  Schema,
} from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { afterResponse } from "../http/after-response.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { SESSION_TAG } from "./agent-sandbox-open.js";
import { holdingRunnerIfFree } from "./coder-host/runner-lease.js";
import { discardedOrLogged } from "./device-discard.js";
import { SANDBOX_RELEASE } from "./sandbox-release-bounds.js";

const ARCHIVE_DELETE = {
  TIMEOUT: Duration.seconds(15),
  CONCURRENCY: 5,
} as const;

export interface SessionSandbox {
  readonly sessionId: string;
  readonly instanceId: string | undefined;
  readonly savedAs?: string | undefined;
}

export interface SessionSandboxesService {
  readonly deleteFor: (session: SessionSandbox) => Effect.Effect<number, SandboxError>;
}

export class SessionSandboxes extends Context.Service<SessionSandboxes, SessionSandboxesService>()(
  "SessionSandboxes",
) {}

function sessionSandboxesOver(api: SandboxService): SessionSandboxesService {
  return {
    deleteFor: ({ sessionId, instanceId, savedAs }) =>
      Effect.gen(function* () {
        const tagged = (yield* api.listTagged(SESSION_TAG, sessionId)).map(
          (sandbox) => sandbox.name,
        );

        const names = new Set(instanceId === undefined ? tagged : [instanceId, ...tagged]);

        for (const name of names) yield* api.delete(name);

        if (savedAs !== undefined) yield* api.deleteSnapshot(savedAs);

        return names.size;
      }),
  };
}

export const sessionSandboxesLayer: Layer.Layer<SessionSandboxes, never, Sandbox> = Layer.effect(
  SessionSandboxes,
  Effect.map(Sandbox, sessionSandboxesOver),
);

export interface SandboxDeleteReach {
  readonly sessionSandboxes: Layer.Layer<SessionSandboxes, never, Sandbox>;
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
  readonly builder: string;
  readonly snapshotId: string | undefined;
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
  Effect.flatMap(Sandbox, (sandbox) =>
    Effect.all(
      [
        seedPartDeleted(sandbox.delete(seed.builder)),
        seed.snapshotId === undefined
          ? Effect.void
          : seedPartDeleted(sandbox.deleteSnapshot(seed.snapshotId)),
      ],
      { concurrency: 2, discard: true },
    ),
  );

export const deletedWithWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SandboxDeleteReach,
  sessions: readonly SessionSandbox[],
  seed: WorkspaceSeedLeft,
) {
  const deleteSession = (session: SessionSandbox) =>
    SessionSandboxes.use((sandboxes) => sandboxes.deleteFor(session)).pipe(
      Effect.provide(reach.sessionSandboxes),
      Effect.timeout(ARCHIVE_DELETE.TIMEOUT),
      Effect.catch((failure) =>
        Effect.logWarning(
          `a deleted workspace's agent's sandbox was not deleted: ${describeDeleteFailure(failure)}`,
        ),
      ),
    );

  const deleteSeed = seedDeleted(seed);

  yield* reach.keepAwake(
    Effect.all(
      [
        Effect.forEach(sessions, deleteSession, {
          concurrency: ARCHIVE_DELETE.CONCURRENCY,
          discard: true,
        }),
        deleteSeed,
      ],
      { concurrency: 2, discard: true },
    ),
  );
});

const SANDBOX_RELEASE_OUTCOME = {
  RELEASED: "released",
  USED_SINCE: "used-since",
  NOT_RELEASING: "not-releasing",
} as const;

type SandboxReleaseOutcome = (typeof SANDBOX_RELEASE_OUTCOME)[keyof typeof SANDBOX_RELEASE_OUTCOME];

export interface SandboxReleaseSweep {
  readonly due: number;
  readonly published: number;
}

interface SandboxReleasesService {
  readonly publish: (sandboxName: string) => Effect.Effect<void, never, DatabaseServices | Sandbox>;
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

const releasedHolding = (sandboxName: string) =>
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

    const api = yield* Sandbox;
    yield* api.delete(sandboxName).pipe(Effect.timeout(SANDBOX_RELEASE.DELETE_TIMEOUT));
    const saved = yield* instanceSnapshotOf(row.value.agentId, sandboxName);

    if (Option.isSome(saved)) {
      yield* api.deleteSnapshot(saved.value.snapshotId);
      yield* forgetSessionSnapshot(saved.value.sessionId, saved.value.snapshotId);
    }

    yield* settleAgentSandboxRelease(sandboxName, AGENT_SANDBOX_STATE.RELEASED);

    return SANDBOX_RELEASE_OUTCOME.RELEASED;
  });

const consumeSandboxRelease = /* @__PURE__ */ Effect.fn("web/consumeSandboxRelease")(
  function* (
    sandboxName: string,
  ): Effect.fn.Return<SandboxReleaseOutcome, unknown, DatabaseServices | Sandbox> {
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
  ): Effect.fn.Return<SandboxReleaseSweep, unknown, DatabaseServices | Sandbox> {
    const releases = yield* SandboxReleases;
    const bounds = releaseBounds(now);
    const seenSince = new Date(now - MAC_PRESENCE.FRESH_MS);
    const settled = yield* settleDeletedHostSandboxReleases(bounds, SANDBOX_RELEASE.SWEEP_LIMIT);
    const rows = yield* releasableAgentSandboxes(bounds, SANDBOX_RELEASE.SWEEP_LIMIT, seenSince);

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
): Effect.Effect<void, never, DatabaseServices | Sandbox> =>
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
  services: Context.Context<DatabaseServices | Sandbox>,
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
