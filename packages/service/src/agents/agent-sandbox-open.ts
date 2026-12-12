import { createHash, randomUUID } from "node:crypto";
import { AGENT_USER, CODEX_PIN } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  adoptedSessionSandbox,
  agentStartSnapshotOf,
  forgetAgentStartSnapshot,
  forgetSessionSnapshot,
  recordSessionSnapshot,
  sessionAgentOf,
  sessionSandboxOf,
  settledSessionSandbox,
  snapshotStillNeeded,
} from "@repo/database/models/agent-session-sandboxes";
import { SANDBOX_PROVIDER } from "@repo/database/schemas/agent-session-sandbox";
import {
  type ListedSandbox,
  type OpenedSandbox,
  SANDBOX_CAPABILITY,
  SANDBOX_STATUS,
  Sandbox,
  SandboxEnding,
  type SandboxError,
  type SandboxRunning,
  type SandboxService,
  SandboxUnavailable,
  SNAPSHOTS_KEPT,
  sandboxProviderCan,
  UP_STATUSES,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Predicate, Schedule } from "effect";
import { afterResponse } from "../http/after-response.js";
import { AgentImage, type AgentSnapshotSource } from "./coder-host/agent-image.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";
import { LINK_SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

const SANDBOX_NAME = "agent-sandbox-";

export const AGENT_TAG = "agentId";

export const SESSION_TAG = "sessionId";

export const ORGANIZATION_TAG = "organizationId";

const AGENT_TAG_BEFORE_RENAME = "lukeAgent";

export function agentTag(tags: Readonly<Record<string, string>> | undefined): string | undefined {
  return tags?.[AGENT_TAG] ?? tags?.[AGENT_TAG_BEFORE_RENAME];
}

const OWN_IMAGE = { blank: true } as const;

export const SANDBOX_ENV = { NO_COLOR: "1", GH_STACK_NO_UPDATE_NOTIFIER: "1" } as const;

const INSTANCE_UNREAD = "the agent's sandbox instance could not be read";

const INSTANCE_UNSETTLED = "the agent's sandbox instance could not be recorded";

const SAVED_SANDBOX_GONE =
  "it expired after a long idle. Send the agent a message to start a fresh one";

const SAVED_SANDBOX_UNRECORDED = "the agent's put-away sandbox could not be recorded";

const SAVED_SANDBOX_MOVED = "the agent's put-away sandbox was opened elsewhere";

const SAVED_SANDBOX_KEPT_FOR = Duration.days(30);

const SAVED_SANDBOX_FORKED_WITHIN = Duration.days(29);

const OWN_DRIVE_KEPT = "/var/tmp/vespin-workspace-kept";

const OWN_DRIVE_MOVED_SCRIPT = [
  'workspace="$1"',
  'kept="$2"',
  'mountpoint -q "$workspace" || exit 0',
  "set -e",
  "for proc in /proc/[0-9]*; do",
  '  pid="${proc#/proc/}"',
  '  [ "$pid" = "$$" ] && continue',
  '  if readlink "$proc/cwd" 2>/dev/null | grep -q "^$workspace\\(/\\|$\\)" || ls -l "$proc/fd" 2>/dev/null | grep -q " $workspace\\(/\\|$\\)"; then',
  '    kill -KILL "$pid" 2>/dev/null || true',
  "  fi",
  "done",
  "sleep 1",
  'rm -rf -- "$kept"',
  'mkdir -p -- "$kept"',
  'cp -a -- "$workspace"/. "$kept"/',
  'umount -- "$workspace"',
  'find "$kept" -mindepth 1 -maxdepth 1 -exec mv -t "$workspace" -- {} +',
  'rmdir -- "$kept"',
  `cd -- "$workspace" && ${LINK_SANDBOX_STATE_FOLDER}`,
].join("\n");

export const ACTIVE_SANDBOX_PROVIDER = SANDBOX_PROVIDER.VERCEL;

const AGENT_HOME_FOLDERS = [CODEX_PIN.HOME];

const IMAGE_RETRY = {
  SPACED: Duration.seconds(10),
  TIMES: 18,
} as const;

function nameBeforeRecorded(sessionId: string): string {
  const digest = createHash("sha256").update(sessionId).digest("hex");

  return `${SANDBOX_NAME}${digest.slice(0, 32)}`;
}

function mintedSandboxName(): string {
  return `${SANDBOX_NAME}${randomUUID().replaceAll("-", "")}`;
}

export interface RecordedSandbox {
  readonly name: string;
  readonly agentId: string;
  readonly savedAs: string | undefined;
  readonly savedAt: Date | undefined;
}

export const recordedSandbox = (
  sessionId: string,
): Effect.Effect<RecordedSandbox | undefined, SandboxUnavailable, DatabaseServices> =>
  sessionSandboxOf(sessionId).pipe(
    Effect.map((stored) =>
      Option.isSome(stored) && stored.value.provider === ACTIVE_SANDBOX_PROVIDER
        ? {
            name: stored.value.instanceId,
            agentId: stored.value.agentId,
            savedAs: stored.value.snapshotId ?? undefined,
            savedAt: stored.value.snapshotAt ?? undefined,
          }
        : undefined,
    ),
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
  );

export const recordedSandboxName = (
  sessionId: string,
): Effect.Effect<string | undefined, SandboxUnavailable, DatabaseServices> =>
  Effect.map(recordedSandbox(sessionId), (recorded) => recorded?.name);

function putAwayOf(sessionId: string, recorded: RecordedSandbox, savedAs: string): ListedSandbox {
  return {
    name: recorded.name,
    status: SANDBOX_STATUS.STOPPED,
    tags: { [SESSION_TAG]: sessionId, [AGENT_TAG]: recorded.agentId },
    snapshotId: savedAs,
  };
}

export const withRecordedSandbox = <A, R>(
  sessionId: string,
  use: (sandboxName: string) => Effect.Effect<A, never, R>,
): Effect.Effect<A | undefined, never, R | DatabaseServices> =>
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

export const settledSandboxName = (
  sessionId: string,
  agentId: string,
): Effect.Effect<string, SandboxUnavailable, DatabaseServices> =>
  Effect.gen(function* () {
    const settled = yield* settledSessionSandbox(
      { sessionId, agentId, recordedAt: yield* DateTime.nowAsDate },
      ACTIVE_SANDBOX_PROVIDER,
      Effect.sync(() => ({ provider: ACTIVE_SANDBOX_PROVIDER, instanceId: mintedSandboxName() })),
    );

    return settled.instanceId;
  }).pipe(
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNSETTLED })),
  );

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

type SandboxLookup = Pick<SandboxService, "get" | "listTagged">;

export const legacySandboxOf = (
  api: SandboxLookup,
  sessionId: string,
  current: string | undefined,
): Effect.Effect<ListedSandbox | undefined, SandboxError> =>
  Effect.gen(function* () {
    const listed = (yield* api.listTagged(SESSION_TAG, sessionId)).find(
      (each) => each.name !== current,
    );

    return listed === undefined ? undefined : yield* api.get(listed.name);
  });

const agentOfSandbox = (
  sessionId: string,
  standing: ListedSandbox,
): Effect.Effect<string | undefined, SandboxUnavailable, DatabaseServices> => {
  const tagged = agentTag(standing.tags);

  if (tagged !== undefined) return Effect.succeed(tagged);

  return sessionAgentOf(sessionId).pipe(
    Effect.map(Option.getOrUndefined),
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
  );
};

const adoptedBeforeRecorded = (api: SandboxLookup, sessionId: string) =>
  Effect.gen(function* () {
    const standing = yield* api.get(nameBeforeRecorded(sessionId));

    if (standing === undefined) return undefined;
    const agentId = yield* agentOfSandbox(sessionId, standing);

    if (agentId === undefined) return undefined;

    const adopted = yield* adoptedSessionSandbox(
      { sessionId, agentId, recordedAt: yield* DateTime.nowAsDate },
      { provider: ACTIVE_SANDBOX_PROVIDER, instanceId: standing.name },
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
): Effect.Effect<ListedSandbox | undefined, SandboxError, DatabaseServices> =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded !== undefined) {
      const standing = yield* api.get(recorded.name);

      if (standing !== undefined) return standing;

      return recorded.savedAs === undefined
        ? yield* legacySandboxOf(api, sessionId, recorded.name)
        : putAwayOf(sessionId, recorded, recorded.savedAs);
    }

    return (
      (yield* adoptedBeforeRecorded(api, sessionId)) ??
      (yield* legacySandboxOf(api, sessionId, undefined))
    );
  });

export const isRecordedSandbox = (
  sessionId: string,
  sandbox: { readonly name: string },
): Effect.Effect<boolean, SandboxUnavailable, DatabaseServices> =>
  Effect.map(recordedSandboxName(sessionId), (recorded) => recorded === sandbox.name);

export const putAwaySnapshotOf = (
  sessionId: string,
): Effect.Effect<string | undefined, SandboxError, Sandbox | DatabaseServices> =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded?.savedAs === undefined || recorded.savedAt === undefined) return undefined;
    const now = yield* DateTime.nowAsDate;

    if (
      now.getTime() - recorded.savedAt.getTime() >=
      Duration.toMillis(SAVED_SANDBOX_FORKED_WITHIN)
    ) {
      return undefined;
    }

    const standing = yield* (yield* Sandbox).get(recorded.name);

    if (standing === undefined) return recorded.savedAs;

    if (UP_STATUSES.has(standing.status)) return undefined;

    return standing.snapshotId === undefined || standing.snapshotId === recorded.savedAs
      ? recorded.savedAs
      : undefined;
  });

export const isPutAway = (
  sessionId: string,
  sandbox: ListedSandbox,
): Effect.Effect<boolean, SandboxUnavailable, DatabaseServices> =>
  Effect.map(
    recordedSandbox(sessionId),
    (recorded) =>
      recorded?.name === sandbox.name &&
      recorded.savedAs !== undefined &&
      sandbox.status === SANDBOX_STATUS.STOPPED,
  );

export function reopenedOf(
  sessionId: string,
  standing: ListedSandbox,
): Effect.Effect<AgentSandboxOf, SandboxEnding | SandboxUnavailable, DatabaseServices> {
  return Effect.gen(function* () {
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded?.name === standing.name) {
      return {
        sessionId,
        name: standing.name,
        tags: { ...standing.tags },
        vcpus: standing.vcpus,
        ...(recorded.savedAs === undefined
          ? undefined
          : {
              savedAs: recorded.savedAs,
              snapshot: { snapshotId: recorded.savedAs, holdsUser: true },
            }),
      };
    }

    if (standing.status !== undefined && standing.status !== SANDBOX_STATUS.STOPPED) {
      return yield* new SandboxEnding({});
    }

    const agentId = yield* agentOfSandbox(sessionId, standing);

    if (agentId === undefined) {
      return yield* new SandboxUnavailable({ detail: INSTANCE_UNSETTLED });
    }

    return {
      sessionId,
      name: yield* settledSandboxName(sessionId, agentId),
      tags: { [SESSION_TAG]: sessionId, [AGENT_TAG]: agentId },
      vcpus: standing.vcpus,
      ...(standing.snapshotId === undefined
        ? undefined
        : { snapshot: { snapshotId: standing.snapshotId, holdsUser: true } }),
    };
  });
}

export interface AgentSandboxOf {
  readonly sessionId: string;
  readonly name: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly vcpus: number | undefined;
  readonly snapshot?: AgentSnapshotSource;
  readonly provider?: SandboxProviderKey;
  readonly savedAs?: string;
  readonly drive?: { readonly fork: { readonly base: string }; readonly at: string };
}

interface OpenedAgentSandbox {
  readonly sandbox: OpenedSandbox;
  readonly created: boolean;
}

const createdFrom = (
  of: AgentSandboxOf,
  from: AgentSnapshotSource | typeof OWN_IMAGE,
  onCreate?: (created: OpenedSandbox) => Promise<void>,
) =>
  Effect.gen(function* () {
    let created = false;

    const sandbox = yield* (yield* Sandbox).getOrCreate(
      {
        name: of.name,
        ...(of.provider === undefined ? undefined : { provider: of.provider }),
        from: "snapshotId" in from ? { snapshotId: from.snapshotId } : OWN_IMAGE,
        ...(of.drive === undefined ? undefined : { drive: of.drive }),
        tags: of.tags,
        ...(of.vcpus === undefined ? undefined : { vcpus: of.vcpus }),
        env: SANDBOX_ENV,
        ...("holdsUser" in from && from.holdsUser
          ? undefined
          : { user: { name: AGENT_USER, homeFolders: AGENT_HOME_FOLDERS } }),
      },
      async (opened) => {
        created = true;
        await onCreate?.(opened);
      },
    );

    return { sandbox, created };
  });

const keepsNoSnapshots = (of: AgentSandboxOf) =>
  of.provider !== undefined && !sandboxProviderCan(of.provider, SANDBOX_CAPABILITY.SNAPSHOT);

const deletedSnapshotOrLogged = (api: SandboxService, snapshotId: string) =>
  api
    .deleteSnapshot(snapshotId)
    .pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`an agent's earlier saved sandbox was not deleted: ${failure.message}`),
      ),
    );

const ownDriveMoved = (api: SandboxService, place: SandboxRunning) =>
  Effect.gen(function* () {
    const ran = yield* api.run(place, {
      command: "sudo",
      args: [
        "bash",
        "-c",
        OWN_DRIVE_MOVED_SCRIPT,
        "move",
        REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
        OWN_DRIVE_KEPT,
      ],
    });

    if (ran.exitCode !== 0) {
      return yield* new SandboxUnavailable({
        retryable: true,
        detail: "the agent's own drive was not moved onto its sandbox's disk",
      });
    }
  });

const releasedSnapshot = (api: SandboxService, snapshotId: string) =>
  snapshotStillNeeded(snapshotId).pipe(
    Effect.flatMap((needed) => (needed ? Effect.void : deletedSnapshotOrLogged(api, snapshotId))),
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's earlier saved sandbox was not released: ${failure._tag}`),
    ),
  );

const startSnapshotReleased = (api: SandboxService, agentId: string) =>
  agentStartSnapshotOf(agentId).pipe(
    Effect.flatMap((started) =>
      Option.isNone(started)
        ? Effect.void
        : Effect.andThen(
            forgetAgentStartSnapshot(agentId, started.value),
            releasedSnapshot(api, started.value),
          ),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`the snapshot an agent started from was not released: ${failure._tag}`),
    ),
  );

const savedSnapshotRecorded = (sessionId: string, instanceId: string, snapshotId: string) =>
  Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;

    return yield* recordSessionSnapshot(sessionId, instanceId, snapshotId, at).pipe(
      Effect.mapError(() => new SandboxUnavailable({ detail: SAVED_SANDBOX_UNRECORDED })),
    );
  });

const savedLatest = (of: AgentSandboxOf, savedAs: string) =>
  Effect.gen(function* () {
    const api = yield* Sandbox;
    const standing = yield* api.get(of.name);

    if (standing === undefined || standing.status === SANDBOX_STATUS.RUNNING) return savedAs;

    if (standing.status !== SANDBOX_STATUS.STOPPED) return yield* new SandboxEnding({});
    const unrecorded = standing.snapshotId === savedAs ? undefined : standing.snapshotId;

    if (unrecorded !== undefined) {
      const kept = yield* savedSnapshotRecorded(of.sessionId, of.name, unrecorded);

      if (!kept) return yield* new SandboxUnavailable({ detail: SAVED_SANDBOX_MOVED });
    }

    yield* api.delete(of.name, SNAPSHOTS_KEPT);

    if (unrecorded === undefined) return savedAs;
    yield* releasedSnapshot(api, savedAs);

    return unrecorded;
  });

const savedWorkForgotten = (sessionId: string, savedAs: string) =>
  Effect.andThen(
    forgetSessionSnapshot(sessionId, savedAs).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a gone saved sandbox was not forgotten: ${failure._tag}`),
      ),
    ),
    Effect.fail(new SandboxUnavailable({ retryable: false, detail: SAVED_SANDBOX_GONE })),
  );

const openedFromSaved = (
  of: AgentSandboxOf,
  snapshot: AgentSnapshotSource,
  savedAs: string,
  onCreate?: (created: OpenedSandbox) => Promise<void>,
) =>
  Effect.flatMap(savedLatest(of, savedAs), (latest) =>
    createdFrom(of, { ...snapshot, snapshotId: latest }, onCreate).pipe(
      Effect.catchTag("SnapshotGone", () => savedWorkForgotten(of.sessionId, latest)),
    ),
  );

export const savedSandboxRunning = (
  sessionId: string,
  standing: ListedSandbox,
): Effect.Effect<SandboxRunning, SandboxError, Sandbox | DatabaseServices> =>
  Effect.gen(function* () {
    const of = yield* reopenedOf(sessionId, standing);

    if (of.snapshot === undefined || of.savedAs === undefined) {
      return yield* new SandboxUnavailable({ detail: SAVED_SANDBOX_MOVED });
    }

    const { sandbox } = yield* openedFromSaved(of, of.snapshot, of.savedAs);

    return { name: sandbox.name, running: sandbox.running };
  });

const openedOnce = (
  of: AgentSandboxOf,
  onCreate?: (created: OpenedSandbox) => Promise<void>,
): Effect.Effect<OpenedAgentSandbox, SandboxError, AgentImage | Sandbox | DatabaseServices> => {
  const { snapshot, savedAs } = of;

  if (snapshot === undefined) {
    if (keepsNoSnapshots(of)) return createdFrom(of, OWN_IMAGE, onCreate);

    return Effect.flatMap(AgentImage, (image) =>
      image.fromBase(of.vcpus)((base) => createdFrom(of, base, onCreate)),
    );
  }

  return savedAs === undefined
    ? createdFrom(of, snapshot, onCreate)
    : openedFromSaved(of, snapshot, savedAs, onCreate);
};

export const openAgentSandbox = (
  of: AgentSandboxOf,
  onCreate?: (created: OpenedSandbox) => Promise<void>,
) =>
  openedOnce(of, onCreate).pipe(
    Effect.retry({
      schedule: Schedule.spaced(IMAGE_RETRY.SPACED),
      times: IMAGE_RETRY.TIMES,
      while: (failure) => Predicate.isTagged(failure, "ImageNotReady"),
    }),
  );

export const openAgentSandboxPromptly = (of: AgentSandboxOf) =>
  openedOnce(of).pipe(
    Effect.tapError((failure) =>
      Predicate.isTagged(failure, "ImageNotReady")
        ? afterResponse("an agent's sandbox opened on its image", openAgentSandbox(of))
        : Effect.void,
    ),
  );

const snapshotsKept = (api: SandboxService, name: string) =>
  Effect.map(
    api.get(name),
    (standing) =>
      standing?.provider === undefined ||
      sandboxProviderCan(standing.provider, SANDBOX_CAPABILITY.SNAPSHOT),
  );

export const putAwaySandbox = (
  api: SandboxService,
  place: SandboxRunning & { readonly session: string },
): Effect.Effect<void, SandboxError, DatabaseServices> =>
  Effect.gen(function* () {
    const recorded = yield* recordedSandbox(place.session);

    if (recorded?.name !== place.name || !(yield* snapshotsKept(api, place.name))) {
      return yield* api.stop(place);
    }

    yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        yield* restore(ownDriveMoved(api, place));
        const savedAs = yield* restore(api.snapshot(place, SAVED_SANDBOX_KEPT_FOR));

        const kept = yield* savedSnapshotRecorded(place.session, place.name, savedAs).pipe(
          Effect.tapError(() => deletedSnapshotOrLogged(api, savedAs)),
        );

        if (!kept) return yield* deletedSnapshotOrLogged(api, savedAs);
        const standing = yield* restore(api.get(place.name));

        if (standing?.running === place.running) {
          yield* restore(api.delete(place.name, SNAPSHOTS_KEPT));
        }

        if (recorded.savedAs !== undefined && recorded.savedAs !== savedAs) {
          yield* restore(releasedSnapshot(api, recorded.savedAs));
        }

        yield* restore(startSnapshotReleased(api, recorded.agentId));
      }),
    );
  }).pipe(Effect.withSpan("web/sandboxPutAway"));

export const savedSnapshotDeleted = (
  api: SandboxService,
  sessionId: string,
): Effect.Effect<void, never, DatabaseServices> =>
  recordedSandbox(sessionId).pipe(
    Effect.flatMap((recorded) =>
      recorded?.savedAs === undefined
        ? Effect.void
        : Effect.andThen(
            api.deleteSnapshot(recorded.savedAs),
            forgetSessionSnapshot(sessionId, recorded.savedAs),
          ),
    ),
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's saved sandbox was not deleted: ${failure._tag}`),
    ),
  );
