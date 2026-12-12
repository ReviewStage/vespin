import { createHash, randomUUID } from "node:crypto";
import { AGENT_USER, CODEX_PIN } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  adoptedSessionSandbox,
  sessionAgentOf,
  sessionSandboxOf,
  settledSessionSandbox,
} from "@repo/database/models/agent-session-sandboxes";
import { SANDBOX_PROVIDER } from "@repo/database/schemas/agent-session-sandbox";
import {
  type CreatedSandbox,
  type ListedSandbox,
  SANDBOX_CAPABILITY,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxDrive,
  SandboxEnding,
  type SandboxError,
  type SandboxService,
  SandboxUnavailable,
  sandboxProviderCan,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { DateTime, Duration, Effect, Option, Predicate, Schedule } from "effect";
import { afterResponse } from "../http/after-response.js";
import { AgentImage, type AgentSnapshotSource } from "./coder-host/agent-image.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "./repository-sandbox-contract.js";

const SANDBOX_NAME = "agent-sandbox-";

export const AGENT_TAG = "agentId";

export const SESSION_TAG = "sessionId";

export const ORGANIZATION_TAG = "organizationId";

const AGENT_TAG_BEFORE_RENAME = "lukeAgent";

export function agentTag(tags: Readonly<Record<string, string>> | undefined): string | undefined {
  return tags?.[AGENT_TAG] ?? tags?.[AGENT_TAG_BEFORE_RENAME];
}

export const AGENT_OWN_DRIVE = {
  own: true,
  at: REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
} as const satisfies SandboxDrive;

const OWN_IMAGE = { blank: true } as const;

export const SANDBOX_ENV = { NO_COLOR: "1", GH_STACK_NO_UPDATE_NOTIFIER: "1" } as const;

const INSTANCE_UNREAD = "the agent's sandbox instance could not be read";

const INSTANCE_UNSETTLED = "the agent's sandbox instance could not be recorded";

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

export const recordedSandboxName = (
  sessionId: string,
): Effect.Effect<string | undefined, SandboxUnavailable, DatabaseServices> =>
  sessionSandboxOf(sessionId).pipe(
    Effect.map((stored) =>
      Option.isSome(stored) && stored.value.provider === ACTIVE_SANDBOX_PROVIDER
        ? stored.value.instanceId
        : undefined,
    ),
    Effect.mapError(() => new SandboxUnavailable({ retryable: true, detail: INSTANCE_UNREAD })),
  );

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
    const recorded = yield* recordedSandboxName(sessionId);

    if (recorded !== undefined) {
      return (yield* api.get(recorded)) ?? (yield* legacySandboxOf(api, sessionId, recorded));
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

export function reopenedOf(
  sessionId: string,
  standing: ListedSandbox,
): Effect.Effect<AgentSandboxOf, SandboxEnding | SandboxUnavailable, DatabaseServices> {
  return Effect.gen(function* () {
    if (yield* isRecordedSandbox(sessionId, standing)) {
      return {
        sessionId,
        name: standing.name,
        tags: { ...standing.tags },
        vcpus: standing.vcpus,
        drive: AGENT_OWN_DRIVE,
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
  readonly drive?: SandboxDrive;
  readonly provider?: SandboxProviderKey;
}

const createdFrom = (
  of: AgentSandboxOf,
  from: AgentSnapshotSource | typeof OWN_IMAGE,
  onCreate?: (created: CreatedSandbox) => Promise<void>,
) =>
  Effect.gen(function* () {
    let created = false;
    let driveKept = false;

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
        driveKept = opened.driveKept;
        await onCreate?.(opened);
      },
    );

    return { sandbox, created, driveKept };
  });

const keepsNoSnapshots = (of: AgentSandboxOf) =>
  of.provider !== undefined && !sandboxProviderCan(of.provider, SANDBOX_CAPABILITY.SNAPSHOT);

const openedOnce = (of: AgentSandboxOf, onCreate?: (created: CreatedSandbox) => Promise<void>) => {
  if (of.snapshot !== undefined) return createdFrom(of, of.snapshot, onCreate);

  if (keepsNoSnapshots(of)) return createdFrom(of, OWN_IMAGE, onCreate);

  return Effect.flatMap(AgentImage, (image) =>
    image.fromBase(of.vcpus)((base) => createdFrom(of, base, onCreate)),
  );
};

export const openAgentSandbox = (
  of: AgentSandboxOf,
  onCreate?: (created: CreatedSandbox) => Promise<void>,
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
