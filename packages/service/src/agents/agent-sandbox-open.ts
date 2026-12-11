import { createHash } from "node:crypto";
import { AGENT_USER, CODEX_PIN } from "@repo/agent-runner/pins";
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
  sandboxProviderCan,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { Duration, Effect, Predicate, Schedule } from "effect";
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

const AGENT_HOME_FOLDERS = [CODEX_PIN.HOME];

const IMAGE_RETRY = {
  SPACED: Duration.seconds(10),
  TIMES: 18,
} as const;

export function agentSandboxName(sessionId: string): string {
  const digest = createHash("sha256").update(sessionId).digest("hex");

  return `${SANDBOX_NAME}${digest.slice(0, 32)}`;
}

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
): Effect.Effect<ListedSandbox | undefined, SandboxError> =>
  Effect.gen(function* () {
    const listed = (yield* api.listTagged(SESSION_TAG, sessionId)).find(
      (each) => each.name !== agentSandboxName(sessionId),
    );

    return listed === undefined ? undefined : yield* api.get(listed.name);
  });

export const agentSandboxOf = (
  api: SandboxLookup,
  sessionId: string,
): Effect.Effect<ListedSandbox | undefined, SandboxError> =>
  Effect.flatMap(api.get(agentSandboxName(sessionId)), (named) =>
    named === undefined ? legacySandboxOf(api, sessionId) : Effect.succeed(named),
  );

export function reopenedOf(
  sessionId: string,
  standing: ListedSandbox,
): Effect.Effect<AgentSandboxOf, SandboxEnding> {
  if (standing.name === agentSandboxName(sessionId)) {
    return Effect.succeed({
      sessionId,
      tags: { ...standing.tags },
      vcpus: standing.vcpus,
      drive: AGENT_OWN_DRIVE,
    });
  }

  if (standing.status !== undefined && standing.status !== SANDBOX_STATUS.STOPPED) {
    return Effect.fail(new SandboxEnding({}));
  }

  const agentId = agentTag(standing.tags);

  return Effect.succeed({
    sessionId,
    tags:
      agentId === undefined
        ? { [SESSION_TAG]: sessionId }
        : { [SESSION_TAG]: sessionId, [AGENT_TAG]: agentId },
    vcpus: standing.vcpus,
    ...(standing.snapshotId === undefined
      ? undefined
      : { snapshot: { snapshotId: standing.snapshotId, holdsUser: true } }),
  });
}

export interface AgentSandboxOf {
  readonly sessionId: string;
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
        name: agentSandboxName(of.sessionId),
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
