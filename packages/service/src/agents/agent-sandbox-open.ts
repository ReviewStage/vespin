import { createHash, randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { agentSandboxHeld } from "@repo/database/models/agent-sandbox-holds";
import {
  agentSandboxStillDeletePending,
  recordAgentSandboxDeleted,
  recordAgentSandboxPutAway,
} from "@repo/database/models/agent-sandboxes";
import {
  adoptedSessionSandbox,
  agentStartSnapshotOf,
  forgetAgentStartSnapshot,
  forgetSessionSandbox,
  forgetSessionSnapshot,
  forgetSessionSnapshotTaking,
  markSessionSnapshotTaking,
  openedSessionSandbox,
  recordSessionInstanceDeleted,
  recordSessionSnapshotTaken,
  recordSessionSnapshotTakingId,
  type SandboxHome,
  type SessionSnapshotRecord,
  type SessionTaking,
  sessionAgentOf,
  sessionSandboxOf,
  sessionSnapshotTakingOf,
  settledSessionSandbox,
  snapshotStillNeeded,
  type TakingSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { recordAgentSandboxOwner } from "@repo/database/models/sandbox-owners";
import {
  type SessionClaimBusy,
  type SessionClaimLost,
  withSessionClaim,
} from "@repo/database/models/session-claims";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import {
  ENDED_STATUSES,
  isSandboxError,
  type ListedSandbox,
  type OpenedSandbox,
  PUT_AWAY,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  SandboxEnding,
  type SandboxError,
  type SandboxGotOrCreated,
  SandboxRegistry,
  type SandboxRunning,
  type SandboxService,
  type SandboxSnapshot,
  SandboxUnavailable,
  SNAPSHOT_PROGRESS,
  SnapshotGone,
  type SnapshotProgress,
  type SnapshotTaking,
  UP_STATUSES,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import {
  Clock,
  DateTime,
  Duration,
  Effect,
  Option,
  Predicate,
  Ref,
  Result,
  Schedule,
} from "effect";
import { bookSandboxUsageCheck } from "../billing/usage-queues.js";
import { afterResponse } from "../http/after-response.js";
import { MAINTENANCE_SWEEP } from "../maintenance/maintenance-bounds.js";
import { AgentImage, type AgentSnapshotSource } from "./coder-host/agent-image.js";
import {
  DRIVE_MOVE,
  DRIVE_TO_DISK_MODE,
  type DriveMove,
  driveMovedToDisk,
  ownDriveReleased,
  ownDriveStanding,
} from "./drive-era.js";
import { LAUNCH_STEP, launchStepTimed } from "./machine/launch-steps.js";
import { credentialsCleared, credentialsUnsealed } from "./sandbox-credentials.js";
import { homeOf } from "./sandbox-home.js";
import { leftBehindAsCause } from "./sandbox-left-behind.js";
import { agentPlacedSandbox, agentSandboxPlaced, onAgentSandbox } from "./sandbox-placement.js";
import {
  recordedSandboxOpen,
  recordedSandboxReplaced,
  recordedSandboxReplacedUndeleted,
  recordedSandboxUse,
} from "./sandbox-use.js";

const SANDBOX_NAME = "agent-sandbox-";

const MINTED_TAIL = /^[0-9a-f]{32}$/u;

export const AGENT_TAG = "agentId";

export function agentTag(tags: Readonly<Record<string, string>> | undefined): string | undefined {
  return tags?.[AGENT_TAG];
}

export const SESSION_TAG = "sessionId";

export const ORGANIZATION_TAG = "organizationId";

export const SANDBOX_ENV = { NO_COLOR: "1", GH_STACK_NO_UPDATE_NOTIFIER: "1" } as const;

const INSTANCE_UNREAD = "the agent's sandbox instance could not be read";

const INSTANCE_UNSETTLED = "the agent's sandbox instance could not be recorded";

const SESSION_HELD = "another open holds the agent's session";

const SESSION_LOST = "the agent's session was taken over while it opened";

const SANDBOX_OWNER_UNRECORDED = "the agent's sandbox owner could not be recorded";

const SAVED_SANDBOX_GONE =
  "it expired after a long idle. Send the agent a message to start a fresh one";

const SAVED_SANDBOX_UNRECORDED = "the agent's put-away sandbox could not be recorded";

const SAVED_SANDBOX_MOVED = "the agent's put-away sandbox was opened elsewhere";

const PROVIDER_ID_LIKE_LABEL =
  "the sandbox provider answered an id shaped like one of our own sandbox labels";

const RESOLVE_HOST_NAME = `getent hosts "$(uname -n)" > /dev/null || printf '127.0.1.1 %s\\n' "$(uname -n)" >> /etc/hosts`;

const SAVED_SANDBOX_FORK_MARGIN = Duration.days(1);

const SAVED_RECORD_RETRY = { FIRST: Duration.millis(200), TIMES: 4 } as const;

const PUT_AWAY_SNAPSHOT = {
  WAIT: Duration.minutes(4),
  POLL: Duration.seconds(3),
} as const;

export const SNAPSHOT_TAKING_GRACE = Duration.sum(
  Duration.seconds(MAINTENANCE_SWEEP.MAX_DURATION_SECONDS),
  Duration.minutes(1),
);

const SNAPSHOT_TAKING_LIMIT = Duration.minutes(30);

const SNAPSHOT_STILL_TAKING: SnapshotProgress = { status: SNAPSHOT_PROGRESS.TAKING };

const SNAPSHOT_UNMARKED = "the put-away's snapshot could not be marked as taking";

const SNAPSHOT_FAILED = "the put-away's snapshot failed";

const SNAPSHOT_RECORDED_ELSEWHERE =
  "a put-away's snapshot was recorded by another of its finishers";

const DRIVE_UNDER_DELETE =
  "the agent's sandbox is still being deleted, and its own drive waits to be moved onto the next";

const IMAGE_RETRY = {
  SPACED: Duration.seconds(10),
  TIMES: 18,
} as const;

export function nameBeforeRecorded(sessionId: string): string {
  const digest = createHash("sha256").update(sessionId).digest("hex");

  return `${SANDBOX_NAME}${digest.slice(0, 32)}`;
}

function mintedSandboxName(): string {
  return `${SANDBOX_NAME}${randomUUID().replaceAll("-", "")}`;
}

type SandboxLookup = Pick<SandboxService, "get" | "ids" | "namespace" | "provider">;

function isMintedName(namespace: string, name: string): boolean {
  const prefix = `${namespace}${SANDBOX_NAME}`;

  return name.startsWith(prefix) && MINTED_TAIL.test(name.slice(prefix.length));
}

function labelOf(api: SandboxLookup, id: string): string {
  return id.startsWith(api.namespace) ? id.slice(api.namespace.length) : id;
}

function providerIdOf(api: SandboxLookup, name: string): string | undefined {
  return api.ids === SANDBOX_IDS.OPAQUE && isMintedName(api.namespace, name) ? undefined : name;
}

const listedById = (api: SandboxLookup, name: string) => {
  const id = providerIdOf(api, name);

  return id === undefined ? Effect.succeed(undefined) : api.get(id);
};

export interface RecordedSandbox {
  readonly provider: string;
  readonly name: string;
  readonly agentId: string;
  readonly deleted: boolean;
  readonly savedAs: string | undefined;
  readonly savedAt: Date | undefined;
  readonly savedExpiresAt: Date | undefined;
}

const recordedWhere = (
  held: (stored: SandboxHome) => boolean,
  sessionId: string,
): Effect.Effect<RecordedSandbox | undefined, SandboxUnavailable, DatabaseServices> =>
  sessionSandboxOf(sessionId).pipe(
    Effect.map((stored) =>
      Option.isSome(stored) && held(stored.value)
        ? {
            provider: stored.value.provider,
            name: stored.value.instanceId,
            agentId: stored.value.agentId,
            deleted: stored.value.instanceDeletedAt !== null,
            savedAs: stored.value.snapshotId ?? undefined,
            savedAt: stored.value.snapshotAt ?? undefined,
            savedExpiresAt: stored.value.snapshotExpiresAt ?? undefined,
          }
        : undefined,
    ),
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
  );

const recordedIn = (home: SandboxHome, sessionId: string) =>
  recordedWhere(
    (stored) => stored.provider === home.provider && stored.namespace === home.namespace,
    sessionId,
  );

export const recordedSandbox = (
  sessionId: string,
): Effect.Effect<
  RecordedSandbox | undefined,
  SandboxUnavailable,
  DatabaseServices | SandboxRegistry
> =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    recordedWhere(
      (stored) =>
        registry.cloudProviders.some((provider) => provider === stored.provider) &&
        stored.namespace === registry.namespace,
      sessionId,
    ),
  );

export const recordedSandboxName = (
  sessionId: string,
): Effect.Effect<string | undefined, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.map(recordedSandbox(sessionId), (recorded) => recorded?.name);

export interface AgentSandbox extends ListedSandbox {
  readonly agentId?: string;
}

function putAwayOf(recorded: RecordedSandbox): AgentSandbox {
  return { name: recorded.name, status: SANDBOX_STATUS.STOPPED, agentId: recorded.agentId };
}

export const withRecordedSandbox = <A, R>(
  sessionId: string,
  use: (sandboxName: string) => Effect.Effect<A, never, R>,
): Effect.Effect<A | undefined, never, R | DatabaseServices | SandboxRegistry> =>
  recordedSandboxName(sessionId).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a sandbox's use went unrecorded: ${failure.message}`),
        undefined,
      ),
    ),
    Effect.flatMap((sandboxName) =>
      sandboxName === undefined ? Effect.succeed(undefined) : use(sandboxName),
    ),
  );

const CLAIM_DETAIL = {
  SessionClaimBusy: SESSION_HELD,
  SessionClaimLost: SESSION_LOST,
} as const;

const claimUnavailable = (failure: SessionClaimBusy | SessionClaimLost | StoreFailure) =>
  new SandboxUnavailable({
    retryable: true,
    detail:
      Predicate.isTagged(failure, "SessionClaimBusy") ||
      Predicate.isTagged(failure, "SessionClaimLost")
        ? CLAIM_DETAIL[failure._tag]
        : INSTANCE_UNSETTLED,
  });

export const sandboxErrorOfClaimed = (
  failure: SandboxError | SessionClaimBusy | SessionClaimLost | StoreFailure,
) => (isSandboxError(failure) ? failure : claimUnavailable(failure));

export const settledSandboxName = (
  sessionId: string,
  agentId: string,
): Effect.Effect<string, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.flatMap(agentPlacedSandbox(agentId), (placed) =>
    settledOn(homeOf(placed), sessionId, agentId),
  );

const settledOn = (home: SandboxHome, sessionId: string, agentId: string) =>
  Effect.gen(function* () {
    const settled = yield* settledSessionSandbox(
      { sessionId, agentId, recordedAt: yield* DateTime.nowAsDate },
      home,
      Effect.sync(() => ({ ...home, instanceId: `${home.namespace}${mintedSandboxName()}` })),
    );

    return settled.instanceId;
  }).pipe(Effect.mapError(claimUnavailable));

export function agentSandboxTags(
  sessionId: string,
  agent: { readonly id: string; readonly organizationId: string },
) {
  return {
    [SESSION_TAG]: sessionId,
    [AGENT_TAG]: agent.id,
    [ORGANIZATION_TAG]: agent.organizationId,
  } satisfies Record<string, string>;
}

const agentOfSandbox = (
  sessionId: string,
  standing: AgentSandbox,
): Effect.Effect<string | undefined, SandboxUnavailable, DatabaseServices> =>
  standing.agentId === undefined
    ? sessionAgentOf(sessionId).pipe(
        Effect.map(Option.getOrUndefined),
        Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
      )
    : Effect.succeed(standing.agentId);

const adoptedBeforeRecorded = (api: SandboxLookup, sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* listedById(api, `${api.namespace}${nameBeforeRecorded(sessionId)}`);

    if (standing === undefined) return undefined;
    const agentId = yield* agentOfSandbox(sessionId, standing);

    if (agentId === undefined) return undefined;

    const adopted = yield* adoptedSessionSandbox(
      { sessionId, agentId, recordedAt: yield* DateTime.nowAsDate },
      { ...homeOf(api), instanceId: standing.name },
    ).pipe(
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNSETTLED }),
      ),
    );

    return adopted.instanceId === standing.name ? standing : undefined;
  });

export const agentSandboxOf = (
  api: SandboxLookup,
  sessionId: string,
): Effect.Effect<AgentSandbox | undefined, SandboxError, DatabaseServices> =>
  Effect.gen(function* () {
    const recorded = yield* recordedIn(homeOf(api), sessionId);

    if (recorded === undefined) return yield* adoptedBeforeRecorded(api, sessionId);

    if (recorded.savedAs !== undefined && recorded.deleted) return putAwayOf(recorded);
    const standing = yield* listedById(api, recorded.name);

    if (standing !== undefined) return { ...standing, agentId: recorded.agentId };

    return recorded.savedAs === undefined ? undefined : putAwayOf(recorded);
  });

export const isRecordedSandbox = (
  sessionId: string,
  sandbox: { readonly name: string },
): Effect.Effect<boolean, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.map(recordedSandboxName(sessionId), (recorded) => recorded === sandbox.name);

export interface PutAwaySnapshot {
  readonly snapshotId: string;
  readonly home: { readonly provider: SandboxProviderKey; readonly namespace: string };
}

function savedExpiryOf(
  savedAt: Date,
  expiresAt: Date | undefined,
  retention: Duration.Duration | undefined,
): Date | undefined {
  if (expiresAt !== undefined) return expiresAt;

  return retention === undefined
    ? undefined
    : new Date(savedAt.getTime() + Duration.toMillis(retention));
}

const pausedSourceResumed = (api: SandboxService, sessionId: string) =>
  withSessionClaim(
    sessionId,
    Effect.gen(function* () {
      if (yield* snapshotTakingStands(api, sessionId)) return undefined;
      const recorded = yield* recordedIn(homeOf(api), sessionId);

      if (recorded === undefined || recorded.deleted) return undefined;
      const id = providerIdOf(api, recorded.name);

      if (id === undefined) return undefined;
      const listed = yield* api.get(id);

      if (listed === undefined || !ENDED_STATUSES.has(listed.status)) return undefined;

      return yield* api.resume(id);
    }),
  ).pipe(Effect.mapError(sandboxErrorOfClaimed));

const forkSourcePausedAgain = (
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
) =>
  Effect.gen(function* () {
    if (yield* snapshotTakingStands(api, place.session)) return;
    const listed = yield* listedById(api, place.name);

    if (listed === undefined || !UP_STATUSES.has(listed.status)) return;
    yield* pausedForLater(api, place);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a fork's paused source was not paused again: ${failure._tag}`),
    ),
  );

const pausedSavedForFork = (api: SandboxService, sessionId: string, agentId: string) =>
  Effect.gen(function* () {
    if (!api.capabilities.snapshot || !(yield* isPausing(api))) return false;
    const resumed = yield* pausedSourceResumed(api, sessionId);

    if (resumed === undefined) return false;
    const place = { ...resumed, session: sessionId };

    yield* snapshotTakenFor(api, place, agentId, (taking, taken) =>
      takenRecordedBeside(api, taking, taken).pipe(
        Effect.ensuring(credentialsUnsealed(api, place)),
      ),
    ).pipe(Effect.ensuring(forkSourcePausedAgain(api, place)));

    return true;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a paused source's snapshot for a fork was not taken: ${failure._tag}`),
        false,
      ),
    ),
  );

export const putAwaySnapshotOf = (
  sessionId: string,
): Effect.Effect<PutAwaySnapshot | undefined, SandboxError, SandboxRegistry | DatabaseServices> =>
  Effect.gen(function* () {
    const standingRecord = yield* recordedSandbox(sessionId);

    if (standingRecord === undefined) return undefined;
    const registry = yield* SandboxRegistry;
    const provider = registry.cloudProviders.find((key) => key === standingRecord.provider);

    if (provider === undefined) return undefined;
    const api = yield* registry.cloud(provider);

    const takenNow = yield* pausedSavedForFork(api, sessionId, standingRecord.agentId);
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded?.savedAs === undefined || recorded.savedAt === undefined) return undefined;

    const expiresAt = savedExpiryOf(
      recorded.savedAt,
      recorded.savedExpiresAt,
      api.snapshotRetention,
    );

    const now = yield* DateTime.nowAsDate;

    if (
      expiresAt !== undefined &&
      now.getTime() >= expiresAt.getTime() - Duration.toMillis(SAVED_SANDBOX_FORK_MARGIN)
    ) {
      return undefined;
    }

    const standing =
      takenNow || recorded.deleted ? undefined : yield* listedById(api, recorded.name);

    if (standing !== undefined) return undefined;

    return { snapshotId: recorded.savedAs, home: { provider, namespace: registry.namespace } };
  });

const isPutAway = (
  sessionId: string,
  sandbox: ListedSandbox,
): Effect.Effect<boolean, SandboxUnavailable, DatabaseServices | SandboxRegistry> =>
  Effect.map(
    recordedSandbox(sessionId),
    (recorded) =>
      recorded?.name === sandbox.name &&
      recorded.savedAs !== undefined &&
      ENDED_STATUSES.has(sandbox.status),
  );

export function reopenedOf(
  sessionId: string,
  standing: AgentSandbox,
): Effect.Effect<
  AgentSandboxOf,
  SandboxEnding | SandboxUnavailable,
  DatabaseServices | SandboxRegistry
> {
  return Effect.gen(function* () {
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded?.name === standing.name) {
      return {
        sessionId,
        agentId: recorded.agentId,
        tags: { [SESSION_TAG]: sessionId, [AGENT_TAG]: recorded.agentId },
        vcpus: standing.vcpus,
        ...(recorded.savedAs === undefined
          ? undefined
          : { savedAs: recorded.savedAs, snapshot: { snapshotId: recorded.savedAs } }),
      };
    }

    if (standing.status !== undefined && !ENDED_STATUSES.has(standing.status)) {
      return yield* new SandboxEnding({});
    }

    const agentId = yield* agentOfSandbox(sessionId, standing);

    if (agentId === undefined) {
      return yield* new SandboxUnavailable({ detail: INSTANCE_UNSETTLED });
    }

    return {
      sessionId,
      agentId,
      tags: { [SESSION_TAG]: sessionId, [AGENT_TAG]: agentId },
      vcpus: standing.vcpus,
    };
  });
}

export interface AgentSandboxOf {
  readonly sessionId: string;
  readonly agentId: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly vcpus: number | undefined;
  readonly snapshot?: AgentSnapshotSource;
  readonly savedAs?: string;
}

export interface OpenedAgentSandbox {
  readonly sandbox: OpenedSandbox;
  readonly created: boolean;
  readonly replaced: string | undefined;
}

const createdRecorded = (agentId: string, sandboxName: string) =>
  Effect.gen(function* () {
    yield* recordAgentSandboxOwner(sandboxName, agentId, yield* DateTime.nowAsDate).pipe(
      Effect.andThen(bookSandboxUsageCheck(sandboxName)),
      Effect.mapError(
        () => new SandboxUnavailable({ retryable: true, detail: SANDBOX_OWNER_UNRECORDED }),
      ),
    );
    yield* recordedSandboxOpen(agentId, sandboxName);
  });

const replacedForgotten = (api: SandboxService, replaced: string) => {
  const id = providerIdOf(api, replaced);

  return id === undefined
    ? recordedSandboxReplaced(replaced)
    : api.delete(id).pipe(
        Effect.matchEffect({
          onSuccess: () => recordedSandboxReplaced(replaced),
          onFailure: (failure) =>
            Effect.andThen(
              Effect.logWarning(
                `a replaced sandbox was not deleted and waits on the sweep: ${failure.message}`,
              ),
              recordedSandboxReplacedUndeleted(replaced),
            ),
        }),
      );
};

const providerAnswered = (api: SandboxService, got: SandboxGotOrCreated) => {
  const name = got.sandbox.name;

  if (providerIdOf(api, name) !== undefined) return Effect.succeed({ ...got, instanceId: name });

  return api.delete(name).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a sandbox with a label-shaped id was not deleted: ${failure.message}`),
    ),
    Effect.andThen(
      Effect.fail(new SandboxUnavailable({ retryable: false, detail: PROVIDER_ID_LIKE_LABEL })),
    ),
  );
};

const hostNameResolved = (api: SandboxService, place: SandboxRunning) =>
  api.run(place, { command: "sudo", args: ["-n", "sh", "-c", RESOLVE_HOST_NAME] }).pipe(
    Effect.flatMap((ran) =>
      ran.exitCode === 0
        ? Effect.void
        : Effect.logWarning(
            `A sandbox's host name was not added to its hosts: exit ${ran.exitCode}`,
          ),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`A sandbox's host name was not added to its hosts: ${failure._tag}`),
    ),
  );

const isPausing = (api: SandboxService) =>
  api.putAway.pipe(
    Effect.map((putAway) => putAway === PUT_AWAY.PAUSE),
    Effect.catchTag("SandboxUnsupported", () => Effect.succeed(false)),
  );

const pausedResumed = (api: SandboxService, sessionId: string) =>
  withSessionClaim(
    sessionId,
    Effect.gen(function* () {
      if (!(yield* isPausing(api))) return undefined;

      if (yield* snapshotTakingStands(api, sessionId)) return undefined;
      const recorded = yield* recordedIn(homeOf(api), sessionId);

      if (recorded === undefined || recorded.savedAs !== undefined) return undefined;
      const id = providerIdOf(api, recorded.name);

      if (id === undefined) return undefined;
      yield* recordedSandboxUse(recorded.name);

      return yield* api.resume(id);
    }),
  ).pipe(Effect.mapError(sandboxErrorOfClaimed));

const resumedBeforeImage = (of: AgentSandboxOf) =>
  Effect.gen(function* () {
    const api = yield* agentPlacedSandbox(of.agentId);
    const stepAnnotations = { agentId: of.agentId, provider: api.provider };

    const sandbox = yield* pausedResumed(api, of.sessionId).pipe(
      launchStepTimed(LAUNCH_STEP.SANDBOX_OPENED),
      Effect.annotateLogs(stepAnnotations),
    );

    if (sandbox === undefined) return undefined;

    yield* hostNameResolved(api, sandbox).pipe(
      launchStepTimed(LAUNCH_STEP.HOST_NAME),
      Effect.annotateLogs(stepAnnotations),
    );

    return { sandbox, created: false, replaced: undefined } satisfies OpenedAgentSandbox;
  });

const openedOnPlacement = (
  api: SandboxService,
  of: AgentSandboxOf,
  from: AgentSnapshotSource,
  recordedAt: Date,
  savedUsed: Ref.Ref<string | undefined>,
) =>
  Effect.gen(function* () {
    const stepAnnotations = { agentId: of.agentId, provider: api.provider };

    const open = (recorded: string | undefined) =>
      Effect.gen(function* () {
        yield* takingSettledBeforeOpen(api, of);
        const stored = yield* recordedIn(homeOf(api), of.sessionId);
        const saved = stored?.savedAs ?? of.savedAs;
        yield* Ref.set(savedUsed, saved);
        const retired = recorded !== undefined && (yield* agentSandboxStillDeletePending(recorded));
        const known = recorded === undefined || retired ? undefined : providerIdOf(api, recorded);

        const replacedGone =
          saved !== undefined && stored?.name === recorded && stored?.deleted === true;

        const id = replacedGone ? undefined : known;

        if (recorded !== undefined && retired && saved === undefined) {
          yield* driveNotStranded(api, recorded);
        }

        if (recorded !== undefined && !retired) yield* recordedSandboxUse(recorded);

        const drive =
          id === undefined || saved !== undefined ? undefined : yield* ownDriveStanding(api, id);

        const got = yield* api
          .getOrCreate({
            ...(id === undefined ? undefined : { id }),
            label: id === undefined || drive === undefined ? mintedSandboxName() : labelOf(api, id),
            from: { snapshotId: saved ?? from.snapshotId },
            tags: of.tags,
            ...(of.vcpus === undefined ? undefined : { vcpus: of.vcpus }),
            env: SANDBOX_ENV,
            ...(drive === undefined ? undefined : { volumes: [drive] }),
          })
          .pipe(leftBehindAsCause);

        return {
          got,
          drive,
          driveDone: known !== undefined && saved !== undefined ? known : undefined,
          replacedGone,
        };
      }).pipe(
        launchStepTimed(LAUNCH_STEP.SANDBOX_OPENED),
        Effect.annotateLogs(stepAnnotations),
        Effect.flatMap(({ got, drive, driveDone, replacedGone }) =>
          Effect.gen(function* () {
            const answered = yield* providerAnswered(api, got);

            if (driveDone !== undefined) yield* ownDriveReleased(api, driveDone);

            return {
              ...answered,
              replacedGone,
              drive:
                drive === undefined
                  ? undefined
                  : got.created
                    ? DRIVE_TO_DISK_MODE.MOVE
                    : DRIVE_TO_DISK_MODE.FINISH,
            };
          }),
        ),
      );

    const { opened, replaced } = yield* openedSessionSandbox(
      { sessionId: of.sessionId, agentId: of.agentId, recordedAt },
      homeOf(api),
      open,
    );

    return { api, opened, replaced, stepAnnotations };
  });

const driveNotStranded = (api: SandboxService, recorded: string) =>
  Effect.gen(function* () {
    const id = providerIdOf(api, recorded);

    if (id === undefined || (yield* ownDriveStanding(api, id)) === undefined) return;

    return yield* new SandboxUnavailable({ retryable: true, detail: DRIVE_UNDER_DELETE });
  });

const createdFrom = (
  of: AgentSandboxOf,
  from: AgentSnapshotSource,
): Effect.Effect<OpenedAgentSandbox, SandboxError, SandboxRegistry | DatabaseServices> =>
  Effect.gen(function* () {
    const recordedAt = yield* DateTime.nowAsDate;
    const registry = yield* SandboxRegistry;
    const placed = yield* registry.open(yield* agentSandboxPlaced(of.agentId));
    const savedUsed = yield* Ref.make<string | undefined>(undefined);

    const { api, opened, replaced, stepAnnotations } = yield* openedOnPlacement(
      placed,
      of,
      from,
      recordedAt,
      savedUsed,
    ).pipe(
      Effect.mapError(sandboxErrorOfClaimed),
      Effect.catchTag("SnapshotGone", (gone) =>
        Effect.flatMap(
          Ref.get(savedUsed),
          (saved): Effect.Effect<never, SandboxError, DatabaseServices> =>
            saved === undefined ? Effect.fail(gone) : savedWorkForgotten(of.sessionId, saved, gone),
        ),
      ),
    );

    const onBox = Effect.andThen(
      hostNameResolved(api, opened.sandbox).pipe(launchStepTimed(LAUNCH_STEP.HOST_NAME)),
      opened.drive === undefined
        ? Effect.void
        : driveMovedToDisk(api, opened.sandbox, opened.drive).pipe(
            launchStepTimed(LAUNCH_STEP.DRIVE_TO_DISK),
          ),
    ).pipe(Effect.annotateLogs(stepAnnotations));

    const recorded = opened.created
      ? Effect.andThen(
          createdRecorded(of.agentId, opened.instanceId),
          replaced === undefined
            ? Effect.void
            : opened.replacedGone
              ? recordedSandboxReplaced(replaced)
              : replacedForgotten(api, replaced),
        )
      : Effect.void;

    yield* Effect.all([onBox, recorded], { concurrency: "unbounded", discard: true });

    return { sandbox: opened.sandbox, created: opened.created, replaced };
  });

const deletedSnapshotOrLogged = (api: SandboxService, snapshotId: string) =>
  api
    .deleteSnapshot(snapshotId)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`an agent's earlier saved sandbox was not deleted: ${failure.message}`),
      ),
    );

const releasedSnapshot = (api: SandboxService, snapshotId: string) =>
  snapshotStillNeeded(api.provider, snapshotId).pipe(
    Effect.flatMap((needed) => (needed ? Effect.void : deletedSnapshotOrLogged(api, snapshotId))),
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's earlier saved sandbox was not released: ${failure._tag}`),
    ),
  );

const startSnapshotSandbox = (api: SandboxService, provider: string | null) =>
  provider === null
    ? Effect.succeed(Option.none<SandboxService>())
    : provider === api.provider
      ? Effect.succeed(Option.some(api))
      : Effect.flatMap(SandboxRegistry, (registry) => {
          const known = registry.cloudProviders.find((each) => each === provider);

          return known === undefined
            ? Effect.succeed(Option.none<SandboxService>())
            : Effect.map(registry.cloud(known), Option.some);
        });

export const startSnapshotReleased = (
  api: SandboxService,
  agentId: string,
): Effect.Effect<void, never, DatabaseServices | SandboxRegistry> =>
  agentStartSnapshotOf(agentId, api.namespace).pipe(
    Effect.flatMap((started) =>
      Option.isNone(started)
        ? Effect.void
        : Effect.andThen(
            forgetAgentStartSnapshot(agentId, started.value.snapshotId),
            Effect.flatMap(startSnapshotSandbox(api, started.value.provider), (held) =>
              Option.isNone(held)
                ? Effect.void
                : releasedSnapshot(held.value, started.value.snapshotId),
            ),
          ),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`the snapshot an agent started from was not released: ${failure._tag}`),
    ),
  );

const savedSnapshotRecorded = <A>(
  record: Effect.Effect<A, StoreFailure, DatabaseServices>,
  savedAs: string,
) =>
  record.pipe(
    Effect.retry({
      schedule: Schedule.exponential(SAVED_RECORD_RETRY.FIRST),
      times: SAVED_RECORD_RETRY.TIMES,
    }),
    Effect.tapError((failure) =>
      Effect.logError(`a put-away's snapshot is kept unrecorded: ${failure._tag}`).pipe(
        Effect.annotateLogs({ savedAs }),
      ),
    ),
    Effect.mapError(() => new SandboxUnavailable({ detail: SAVED_SANDBOX_UNRECORDED })),
  );

const savedWorkForgotten = (sessionId: string, savedAs: string, gone: SnapshotGone) =>
  Effect.andThen(
    forgetSessionSnapshot(sessionId, savedAs).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a gone saved sandbox was not forgotten: ${failure._tag}`),
      ),
    ),
    Effect.fail(
      new SnapshotGone({
        ...(gone.call === undefined ? undefined : { call: gone.call }),
        detail: SAVED_SANDBOX_GONE,
      }),
    ),
  );

const openedFromSaved = (of: AgentSandboxOf, snapshot: AgentSnapshotSource, savedAs: string) =>
  createdFrom(of, { ...snapshot, snapshotId: savedAs });

const savedSandboxRunning = (
  sessionId: string,
  standing: AgentSandbox,
): Effect.Effect<SandboxRunning, SandboxError, SandboxRegistry | DatabaseServices> =>
  Effect.gen(function* () {
    const of = yield* reopenedOf(sessionId, standing);

    if (of.snapshot === undefined || of.savedAs === undefined) {
      return yield* new SandboxUnavailable({ detail: SAVED_SANDBOX_MOVED });
    }

    const { sandbox } = yield* openedFromSaved(of, of.snapshot, of.savedAs);

    return { name: sandbox.name, running: sandbox.running };
  });

function runningOf(sandbox: ListedSandbox): SandboxRunning | undefined {
  return sandbox.status === SANDBOX_STATUS.RUNNING && sandbox.running !== undefined
    ? { name: sandbox.name, running: sandbox.running }
    : undefined;
}

export const recordedSandboxRunning = (
  api: SandboxService,
  sessionId: string,
  sandbox: AgentSandbox,
): Effect.Effect<SandboxRunning | undefined, SandboxError, SandboxRegistry | DatabaseServices> =>
  Effect.gen(function* () {
    if (yield* snapshotTakingStands(api, sessionId)) return yield* new SandboxEnding({});

    const running = runningOf(sandbox);

    if (running !== undefined) return running;

    if (!ENDED_STATUSES.has(sandbox.status)) return undefined;

    if (yield* isPutAway(sessionId, sandbox)) return yield* savedSandboxRunning(sessionId, sandbox);
    const resumed = yield* pausedResumed(api, sessionId);

    return resumed === undefined ? undefined : { name: resumed.name, running: resumed.running };
  });

const openedOnce = (
  of: AgentSandboxOf,
  published: Ref.Ref<boolean>,
): Effect.Effect<
  OpenedAgentSandbox,
  SandboxError,
  AgentImage | SandboxRegistry | DatabaseServices
> => {
  const { snapshot, savedAs } = of;

  if (snapshot === undefined) {
    return Effect.flatMap(resumedBeforeImage(of), (resumed) =>
      resumed === undefined
        ? Effect.flatMap(AgentImage, (image) =>
            onAgentSandbox(
              of.agentId,
              image.fromBase(of.vcpus, published)((base) => createdFrom(of, base)),
            ),
          )
        : Effect.succeed(resumed),
    );
  }

  return savedAs === undefined ? createdFrom(of, snapshot) : openedFromSaved(of, snapshot, savedAs);
};

const openedWhenImageReady = (of: AgentSandboxOf, published: Ref.Ref<boolean>) =>
  openedOnce(of, published).pipe(
    Effect.retry({
      schedule: Schedule.spaced(IMAGE_RETRY.SPACED),
      times: IMAGE_RETRY.TIMES,
      while: (failure) => Predicate.isTagged(failure, "ImageNotReady"),
    }),
  );

export const openAgentSandbox = (of: AgentSandboxOf) =>
  Effect.flatMap(Ref.make(false), (published) => openedWhenImageReady(of, published));

export const openAgentSandboxPromptly = (of: AgentSandboxOf) =>
  Effect.flatMap(Ref.make(false), (published) =>
    openedOnce(of, published).pipe(
      Effect.tapError((failure) =>
        Predicate.isTagged(failure, "ImageNotReady")
          ? afterResponse(
              "an agent's sandbox opened on its image",
              openedWhenImageReady(of, published),
            )
          : Effect.void,
      ),
    ),
  );

const keptUpForChat = (api: SandboxService, sandboxName: string) =>
  Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);

    if (!(yield* agentSandboxHeld(sandboxName, now, [AGENT_SANDBOX_BEAT_KIND.CHAT]))) return false;
    const standing = yield* api.get(sandboxName);

    return standing !== undefined && UP_STATUSES.has(standing.status);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a put-away's second look at its holds failed: ${failure._tag}`),
        false,
      ),
    ),
  );

const pausedForLater = (
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
) =>
  withSessionClaim(
    place.session,
    Effect.gen(function* () {
      if (yield* keptUpForChat(api, place.name)) {
        return yield* Effect.logInfo(
          "a put-away kept its sandbox up: a chat beat landed before it",
        );
      }

      yield* api.pause(place);
    }),
    Duration.zero,
  ).pipe(
    Effect.catchTag("SessionClaimBusy", () =>
      Effect.logInfo("a put-away kept its sandbox up: an open holds its session"),
    ),
    Effect.mapError(sandboxErrorOfClaimed),
  );

const replacedReleased = (api: SandboxService, saved: SessionSnapshotRecord, savedAs: string) =>
  saved.kept && saved.replaced !== undefined && saved.replaced !== savedAs
    ? releasedSnapshot(api, saved.replaced)
    : Effect.void;

const instanceDeletedRecorded = (sandboxName: string) =>
  Effect.andThen(
    recordAgentSandboxDeleted(sandboxName),
    Effect.flatMap(DateTime.nowAsDate, (at) => recordSessionInstanceDeleted(sandboxName, at)),
  );

const deletedRecorded = (sandboxName: string) =>
  instanceDeletedRecorded(sandboxName).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a put-away's deleted sandbox was not recorded: ${failure._tag}`),
    ),
  );

interface PutAwayTaking {
  readonly sessionId: string;
  readonly sandboxName: string;
  readonly agentId: string;
  readonly source: string;
  readonly since: Date;
}

const takeOf = (taking: PutAwayTaking, taken: SandboxSnapshot) => ({
  sessionId: taking.sessionId,
  source: taking.source,
  instanceId: taking.sandboxName,
  snapshotId: taken.id,
  at: taking.since,
  expiresAt: taken.expiresAt,
});

const takingMarked = (taking: PutAwayTaking) =>
  markSessionSnapshotTaking(taking, taking.sandboxName, taking.since).pipe(
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: SNAPSHOT_UNMARKED })),
  );

const takingIdRecorded = (taking: PutAwayTaking, snapshotId: string) =>
  recordSessionSnapshotTakingId(taking, snapshotId).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a put-away's snapshot id was not recorded: ${failure._tag}`),
    ),
  );

const unclaimedReleased = (api: SandboxService, snapshotId: string) =>
  Effect.andThen(Effect.logInfo(SNAPSHOT_RECORDED_ELSEWHERE), releasedSnapshot(api, snapshotId));

const takenRecordedBeside = (api: SandboxService, taking: PutAwayTaking, taken: SandboxSnapshot) =>
  Effect.gen(function* () {
    const saved = yield* savedSnapshotRecorded(
      recordSessionSnapshotTaken(takeOf(taking, taken)),
      taken.id,
    );

    if (!saved.claimed) return yield* unclaimedReleased(api, taken.id);

    if (!saved.kept) return yield* deletedSnapshotOrLogged(api, taken.id);
    yield* replacedReleased(api, saved, taken.id);
  });

const takenRecordedAndDeleted = (
  api: SandboxService,
  taking: PutAwayTaking,
  taken: SandboxSnapshot,
) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const saved = yield* savedSnapshotRecorded(
        recordAgentSandboxPutAway(takeOf(taking, taken)),
        taken.id,
      );

      if (!saved.claimed) {
        yield* restore(unclaimedReleased(api, taken.id));

        return false;
      }

      if (!saved.kept) {
        yield* deletedSnapshotOrLogged(api, taken.id);

        return false;
      }

      const displacedReleased = Effect.andThen(
        restore(replacedReleased(api, saved, taken.id)),
        restore(startSnapshotReleased(api, taking.agentId)),
      );

      yield* restore(api.delete(taking.sandboxName)).pipe(Effect.ensuring(displacedReleased));
      yield* deletedRecorded(taking.sandboxName);

      return true;
    }),
  );

const takenSettled = (api: SandboxService, taking: PutAwayTaking, taken: SandboxSnapshot) =>
  Effect.gen(function* () {
    if (api.capabilities.snapshotKeepsSource && (yield* keptUpForChat(api, taking.sandboxName))) {
      yield* Effect.logInfo(
        "a put-away kept its sandbox up: a chat beat landed during its snapshot",
      );

      yield* takenRecordedBeside(api, taking, taken);

      return false;
    }

    return yield* takenRecordedAndDeleted(api, taking, taken);
  });

const takingForgotten = (api: SandboxService, taking: PutAwayTaking, snapshotId?: string) =>
  Effect.gen(function* () {
    const forgot = yield* forgetSessionSnapshotTaking(taking).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a put-away's failed snapshot was not forgotten: ${failure._tag}`),
          false,
        ),
      ),
    );

    if (forgot && snapshotId !== undefined) yield* deletedSnapshotOrLogged(api, snapshotId);
  });

const progressSettled = <E, R>(
  api: SandboxService,
  taking: PutAwayTaking,
  progress: SnapshotProgress,
  taken: (snapshotId: string) => Effect.Effect<unknown, E, R>,
) => {
  switch (progress.status) {
    case SNAPSHOT_PROGRESS.TAKING:
      return Effect.succeed(false);
    case SNAPSHOT_PROGRESS.TAKEN:
      return Effect.as(taken(progress.snapshotId), true);
    case SNAPSHOT_PROGRESS.FAILED:
      return Effect.as(takingForgotten(api, taking, progress.snapshotId), true);
    case SNAPSHOT_PROGRESS.NONE:
      return Effect.as(takingForgotten(api, taking), true);
  }
};

const progressAwaited = (api: SandboxService, sandboxName: string, taking: SnapshotTaking) =>
  api.snapshotProgress(sandboxName, taking).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(PUT_AWAY_SNAPSHOT.POLL),
      until: (progress) => progress.status !== SNAPSHOT_PROGRESS.TAKING,
    }),
    Effect.timeoutOption(PUT_AWAY_SNAPSHOT.WAIT),
    Effect.map(Option.getOrElse((): SnapshotProgress => SNAPSHOT_STILL_TAKING)),
  );

const isTakingStale = (since: Date, now: number) =>
  now - since.getTime() >= Duration.toMillis(SNAPSHOT_TAKING_GRACE);

const progressAbandonedAfter = (
  progress: SnapshotProgress,
  since: Date,
  snapshotId: string | undefined,
  now: number,
): SnapshotProgress =>
  progress.status === SNAPSHOT_PROGRESS.TAKING &&
  now - since.getTime() >= Duration.toMillis(SNAPSHOT_TAKING_LIMIT)
    ? { status: SNAPSHOT_PROGRESS.FAILED, snapshotId }
    : progress;

const standingProgress = (api: SandboxService, taking: PutAwayTaking, standing: SessionTaking) =>
  Effect.gen(function* () {
    const snapshotId = standing.takingSnapshotId ?? undefined;

    const read = yield* api.snapshotProgress(taking.sandboxName, {
      source: taking.source,
      snapshotId,
    });

    return progressAbandonedAfter(read, taking.since, snapshotId, yield* Clock.currentTimeMillis);
  });

const snapshotTakenFor = <E, R>(
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
  agentId: string,
  settled: (
    taking: PutAwayTaking,
    taken: SandboxSnapshot,
    moved: DriveMove,
  ) => Effect.Effect<void, E, R>,
) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const moved = yield* restore(driveMovedToDisk(api, place, DRIVE_TO_DISK_MODE.MOVE));
      const since = yield* DateTime.nowAsDate;
      const source = yield* restore(api.snapshotSource(place));

      const taking: PutAwayTaking = {
        sessionId: place.session,
        sandboxName: place.name,
        agentId,
        source,
        since,
      };

      if (!(yield* restore(takingMarked(taking)))) {
        return yield* Effect.logWarning("a put-away's sandbox was opened anew before its snapshot");
      }

      const started = yield* Effect.result(
        Effect.andThen(credentialsCleared(api, place), api.snapshotStarted(place, source)),
      );

      const startedAs = Result.isSuccess(started) ? started.success : undefined;
      const snapshotId = startedAs?.id;

      if (snapshotId !== undefined) yield* takingIdRecorded(taking, snapshotId);

      const first = yield* api.snapshotProgress(place.name, { source, snapshotId });

      const progress =
        first.status === SNAPSHOT_PROGRESS.TAKING
          ? yield* restore(progressAwaited(api, place.name, { source, snapshotId }))
          : first;

      yield* progressSettled(api, taking, progress, (taken) =>
        settled(
          taking,
          taken === startedAs?.id ? startedAs : { id: taken, expiresAt: undefined },
          moved,
        ),
      );

      if (progress.status === SNAPSHOT_PROGRESS.TAKING) {
        return yield* Effect.logInfo(
          "a put-away's snapshot outlasted its wait and is left to the sweep",
        );
      }

      if (Result.isFailure(started) && progress.status !== SNAPSHOT_PROGRESS.TAKEN) {
        return yield* Effect.fail(started.failure);
      }

      if (progress.status !== SNAPSHOT_PROGRESS.TAKEN) {
        return yield* new SandboxUnavailable({ retryable: true, detail: SNAPSHOT_FAILED });
      }
    }),
  );

const savedAndDeleted = (
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
  agentId: string,
) =>
  snapshotTakenFor(api, place, agentId, (taking, taken, moved) =>
    takenSettled(api, taking, taken).pipe(
      Effect.onError(() => credentialsUnsealed(api, place)),
      Effect.flatMap((deleted) => {
        if (!deleted) return credentialsUnsealed(api, place);

        return moved === DRIVE_MOVE.MOVED ? ownDriveReleased(api, place.name) : Effect.void;
      }),
    ),
  );

const takingSettledBeforeOpen = (api: SandboxService, of: AgentSandboxOf) =>
  Effect.gen(function* () {
    const standing = yield* sessionSnapshotTakingOf(of.sessionId, homeOf(api)).pipe(
      Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
    );

    if (Option.isNone(standing)) return;

    const taking: PutAwayTaking = {
      sessionId: of.sessionId,
      sandboxName: standing.value.instanceId,
      agentId: of.agentId,
      source: standing.value.takingSource,
      since: standing.value.takingSince,
    };

    const progress = yield* standingProgress(api, taking, standing.value);
    const stale = isTakingStale(taking.since, yield* Clock.currentTimeMillis);

    if (
      progress.status === SNAPSHOT_PROGRESS.TAKING ||
      (progress.status === SNAPSHOT_PROGRESS.NONE && !stale)
    ) {
      return yield* new SandboxEnding({});
    }

    yield* progressSettled(api, taking, progress, (taken) =>
      api.capabilities.snapshotKeepsSource
        ? takenRecordedBeside(api, taking, { id: taken, expiresAt: undefined })
        : takenRecordedAndDeleted(api, taking, { id: taken, expiresAt: undefined }),
    );
  });

export const putAwaySandbox = (
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
): Effect.Effect<void, SandboxError, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const recorded = yield* recordedIn(homeOf(api), place.session);

    if (recorded?.name !== place.name) {
      return yield* Effect.logWarning("an unrecorded sandbox is left to its own lifetime");
    }

    if ((yield* api.putAway) === PUT_AWAY.PAUSE) return yield* pausedForLater(api, place);

    yield* savedAndDeleted(api, place, recorded.agentId);
  }).pipe(Effect.withSpan("web/sandboxPutAway"));

export const putAwayDeleteRetried = (
  api: SandboxService,
  sandboxName: string,
): Effect.Effect<boolean, SandboxError | StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    if (!(yield* agentSandboxStillDeletePending(sandboxName))) return false;
    const now = new Date(yield* Clock.currentTimeMillis);

    if (yield* agentSandboxHeld(sandboxName, now)) return false;
    yield* api.delete(sandboxName);
    yield* instanceDeletedRecorded(sandboxName);

    return true;
  });

export const withNoSnapshotTaking = <A, R>(
  api: SandboxService,
  sessionId: string,
  use: Effect.Effect<A, SandboxError, R>,
): Effect.Effect<A, SandboxError, R | DatabaseServices> =>
  withSessionClaim(
    sessionId,
    Effect.gen(function* () {
      if (yield* snapshotTakingStands(api, sessionId)) return yield* new SandboxEnding({});

      return yield* use;
    }),
    Duration.zero,
  ).pipe(Effect.mapError(sandboxErrorOfClaimed));

export const snapshotTakingStands = (
  api: SandboxService,
  sessionId: string,
): Effect.Effect<boolean, SandboxUnavailable, DatabaseServices> =>
  sessionSnapshotTakingOf(sessionId, homeOf(api)).pipe(
    Effect.map(Option.isSome),
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
  );

export const putAwayResumed = (
  api: SandboxService,
  standing: TakingSessionSandbox,
): Effect.Effect<boolean, SandboxError | StoreFailure, DatabaseServices | SandboxRegistry> =>
  Effect.gen(function* () {
    const taking: PutAwayTaking = {
      sessionId: standing.sessionId,
      sandboxName: standing.instanceId,
      agentId: standing.agentId,
      source: standing.takingSource,
      since: standing.takingSince,
    };

    const progress = yield* standingProgress(api, taking, standing);

    return yield* progressSettled(api, taking, progress, (taken) =>
      takenSettled(api, taking, { id: taken, expiresAt: undefined }),
    );
  });

export const discardedSessionForgotten = (
  api: SandboxService,
  sessionId: string,
  instanceId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const recorded = yield* recordedIn(homeOf(api), sessionId).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a discarded agent's saved sandbox was not read: ${failure._tag}`),
          undefined,
        ),
      ),
    );

    yield* forgetSessionSandbox(sessionId, instanceId);

    if (recorded?.savedAs !== undefined) yield* releasedSnapshot(api, recorded.savedAs);
  });
