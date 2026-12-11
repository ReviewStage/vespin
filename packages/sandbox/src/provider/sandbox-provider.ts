import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { Sandbox } from "@insforge/instabox-sdk";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
import { Config, Duration, Effect, Option, Schema } from "effect";
import { onInstance } from "../native-commands.js";
import { providerFetch } from "../provider-requests.js";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_STOP_AFTER, SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import {
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  SANDBOX_ROUTED_PORT,
  type SandboxCapabilities,
} from "../vocabulary.js";
import { instaboxFileBytes, sailFileBytes, vercelFileBytes } from "./file-bytes.js";
import { instaboxCommands } from "./instabox-commands.js";
import { instaboxRefusal, sailRefusal, vercelRefusal } from "./refusals.js";
import { sailCommands } from "./sail-commands.js";
import {
  instaboxSnapshotProgressOf,
  sailSnapshotProgressOf,
  vercelSnapshotProgressOf,
  vercelSnapshotSourceOf,
} from "./snapshot-progress.js";
import { SAIL_SNAPSHOT_EXPIRY, VERCEL_SNAPSHOT_EXPIRY } from "./snapshots.js";
import {
  instaboxStateOf,
  sailStateOf,
  vercelSessionKept,
  vercelSessionOf,
  vercelSnapshotCreated,
  vercelStateOf,
} from "./states.js";
import { instaboxVcpusOf, sailVcpusOf, vercelVcpusOf } from "./vcpus.js";
import { vercelCommands } from "./vercel-commands.js";

const VERCEL_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: false,
  snapshotEventual: false,
  sizes: true,
  pause: true,
  stdin: true,
  volumes: true,
};

const SAIL_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: true,
  snapshotEventual: false,
  sizes: true,
  pause: true,
  stdin: true,
  volumes: true,
};

const INSTABOX_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: true,
  snapshotEventual: true,
  sizes: true,
  pause: true,
  stdin: false,
  volumes: false,
};

const INSTABOX_PLAN_ENVIRONMENT = "INSTABOX_PLAN";

const INSTABOX_PLAN = {
  FREE: "free",
  PRO: "pro",
  BUILDER: "builder",
  TEAM: "team",
} as const;

type InstaboxPlan = (typeof INSTABOX_PLAN)[keyof typeof INSTABOX_PLAN];

const INSTABOX_CALLS_AT_ONCE = {
  [INSTABOX_PLAN.FREE]: 32,
  [INSTABOX_PLAN.PRO]: 64,
  [INSTABOX_PLAN.BUILDER]: 256,
  [INSTABOX_PLAN.TEAM]: 256,
} as const satisfies Record<InstaboxPlan, number>;

const INSTABOX_IDLE_PAUSE = {
  [INSTABOX_PLAN.FREE]: undefined,
  [INSTABOX_PLAN.PRO]: SANDBOX_STOP_AFTER,
  [INSTABOX_PLAN.BUILDER]: SANDBOX_STOP_AFTER,
  [INSTABOX_PLAN.TEAM]: SANDBOX_STOP_AFTER,
} as const satisfies Record<InstaboxPlan, Duration.Duration | undefined>;

const instaboxPlan = Config.Literals(Object.values(INSTABOX_PLAN), INSTABOX_PLAN_ENVIRONMENT).pipe(
  Config.withDefault(INSTABOX_PLAN.FREE),
);

const NOT_FOUND_STATUS = 404;

function vercelDriveStands(name: string): Promise<boolean> {
  return Drive.get({ name }).then(
    () => true,
    (cause: unknown) => {
      if (cause instanceof DriveAPIError && cause.response.status === NOT_FOUND_STATUS) {
        return false;
      }

      throw cause;
    },
  );
}

const VERCEL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.VERCEL,
  open: () =>
    vercel({
      timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
      ports: [SANDBOX_ROUTED_PORT],
      daemonSsePort: false,
    }),
  commands: onInstance(vercelCommands),
  lifetime: SANDBOX_UNEXTENDED_LIFETIME,
  ids: SANDBOX_IDS.LABELED,
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: VERCEL_CAPABILITIES,
  classify: vercelRefusal,
  files: vercelFileBytes,
  stateOf: vercelStateOf,
  sessionOf: vercelSessionOf,
  sessionKept: vercelSessionKept,
  snapshotCreated: vercelSnapshotCreated,
  vcpusOf: vercelVcpusOf,
  snapshotSourceOf: vercelSnapshotSourceOf,
  snapshotProgressOf: vercelSnapshotProgressOf,
  createOptions: { tags: true, restoreEnv: true, sizes: true },
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.NONE,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  snapshotExpiry: VERCEL_SNAPSHOT_EXPIRY,
  volumeStands: vercelDriveStands,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  commands: onInstance(sailCommands),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: SAIL_CAPABILITIES,
  classify: sailRefusal,
  files: sailFileBytes,
  stateOf: sailStateOf,
  vcpusOf: sailVcpusOf,
  snapshotProgressOf: sailSnapshotProgressOf,
  createOptions: { tags: false, restoreEnv: false, sizes: true },
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.SOURCE_ALLOWLIST,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  snapshotExpiry: SAIL_SNAPSHOT_EXPIRY,
};

const INSTABOX_MACHINE_PREFIX = "m_";

function instaboxHostId(machineId: string): string {
  return machineId.startsWith(INSTABOX_MACHINE_PREFIX)
    ? machineId.slice(INSTABOX_MACHINE_PREFIX.length)
    : machineId;
}

const INSTABOX_STATE_PATHS = new Set(["/v1/machines", "/v1/machines/{id}"]);

const INSTABOX_OPERATIONS_PATH = "/v1/operations/";

const InstaboxStateSchema = Schema.Struct({
  state: Schema.optional(Schema.String),
  phase: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
});

const decodeInstaboxState = Schema.decodeUnknownOption(InstaboxStateSchema);

function instaboxStateAttributes({ body }: { readonly body: unknown }) {
  const read = decodeInstaboxState(body);

  if (Option.isNone(read)) return {};
  const { state, phase, type } = read.value;

  return {
    ...(state === undefined ? undefined : { "instabox.state": state }),
    ...(phase === undefined ? undefined : { "instabox.phase": phase }),
    ...(type === undefined ? undefined : { "instabox.type": type }),
  };
}

const instaboxFetch = providerFetch((input, init) => globalThis.fetch(input, init), {
  readsBody: (path) => INSTABOX_STATE_PATHS.has(path) || path.startsWith(INSTABOX_OPERATIONS_PATH),
  attributesOf: instaboxStateAttributes,
});

function instaboxForPlan(plan: InstaboxPlan) {
  const idlePause = INSTABOX_IDLE_PAUSE[plan];

  if (idlePause === undefined) return instabox({ vault: false, fetch: instaboxFetch });

  return instabox({
    vault: false,
    autoSuspendMs: Duration.toMillis(idlePause),
    fetch: instaboxFetch,
  });
}

const INSTABOX_SANDBOX_ENTRY: Omit<SandboxProviderEntry, "open" | "callBound"> = {
  key: SANDBOX_PROVIDER.INSTABOX,
  commands: onInstance(instaboxCommands),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
  capabilities: INSTABOX_CAPABILITIES,
  classify: instaboxRefusal,
  files: instaboxFileBytes,
  stateOf: instaboxStateOf,
  vcpusOf: instaboxVcpusOf,
  snapshotProgressOf: instaboxSnapshotProgressOf,
  createOptions: { tags: true, restoreEnv: false, sizes: false },
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE,
    billed: true,
  },
  routeHolds: (route, id, port) =>
    route.protocol === "https:" &&
    route.username === "" &&
    route.password === "" &&
    route.port === "" &&
    route.hostname.startsWith(`${port}-${instaboxHostId(id)}.`.toLowerCase()),
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  swapRemovedForSnapshot: true,
  activity: {
    hold: (instanceId, leaseId, ttlSeconds) =>
      Sandbox.holdActivity(instanceId, leaseId, { ttlSeconds }),
    release: (instanceId, leaseId) => Sandbox.releaseActivity(instanceId, leaseId),
  },
  snapshotExpiry: undefined,
};

export const cloudSandboxEntries: Effect.Effect<
  readonly SandboxProviderEntry[],
  Config.ConfigError
> = Effect.map(instaboxPlan, (plan) => [
  VERCEL_SANDBOX_ENTRY,
  SAIL_SANDBOX_ENTRY,
  {
    ...INSTABOX_SANDBOX_ENTRY,
    open: () => instaboxForPlan(plan),
    callBound: INSTABOX_CALLS_AT_ONCE[plan],
  },
]);
