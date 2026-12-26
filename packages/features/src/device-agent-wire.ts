import {
  arrayReadingKnown,
  DEVICE_ARCH,
  type DeviceArch,
  githubRepositoryFullNameSchema,
  itemKind,
  optionalReadingUnknown,
} from "@repo/wire";
import { DEVICE_PLATFORM, DEVICE_SETUP, DEVICE_SETUP_FAILURE_MAX_CHARS } from "@repo/wire/agents";
import { Schema as EffectSchema } from "effect";
import { checkoutIdentitySchema } from "./checkout-identity.js";
import { DEVICE_AGENT_FOLDER } from "./checkout-path.js";
import { HOST_TARGET } from "./host-release.js";
import { wireUuidSchema } from "./service-wire.js";

export {
  DEVICE_KIND,
  DEVICE_PLATFORM,
  DEVICE_SETUP,
  DEVICE_SETUP_FAILURE_MAX_CHARS,
  type DevicePlatform,
} from "@repo/wire/agents";

const MEDIA_TRANSFER_WAIT_MS = 200_000;

export const DEVICE_AGENT_BOUNDS = {
  WORKTREE_MS: 25 * 60 * 1000,
  MAX_ANSWER_BYTES: 8 * 1024 * 1024,
  MAX_DIFF_CHARS: 8 * 1024 * 1024,
  DIFF_WAIT_MS: 60_000,
  MAX_FILES_LINE_BYTES: 3_000_000,
  MAX_LINES_READ_BYTES: 2_000_000,
  MAX_PROBE_HEAD_BYTES: 4_096,
  UPLOAD_WAIT_MS: MEDIA_TRANSFER_WAIT_MS,
  FETCH_WAIT_MS: MEDIA_TRANSFER_WAIT_MS,
} as const;

export const DEVICE_AGENT_LINE_KIND = {
  LAUNCH: "launch",
  MESSAGE: "message",
  STOP: "stop",
  RETUNE: "retune",
  FILES: "files",
  DISCARD: "discard",
  RESTORE: "restore",
} as const;

export type DeviceAgentLineKind =
  (typeof DEVICE_AGENT_LINE_KIND)[keyof typeof DEVICE_AGENT_LINE_KIND];

export const DEVICE_LAUNCH_STEP = {
  PREPARING: "preparing",
  FETCHING: "fetching",
  STARTING: "starting",
} as const;

export type DeviceLaunchStep = (typeof DEVICE_LAUNCH_STEP)[keyof typeof DEVICE_LAUNCH_STEP];

export const DEVICE_LAUNCH_STEPS: readonly DeviceLaunchStep[] = Object.values(DEVICE_LAUNCH_STEP);

export const DEVICE_LAUNCH_UNSTARTED = {
  GITHUB_SIGN_IN: "github-sign-in",
} as const;

export type DeviceLaunchUnstarted =
  (typeof DEVICE_LAUNCH_UNSTARTED)[keyof typeof DEVICE_LAUNCH_UNSTARTED];

export const DEVICE_AGENT_REQUEST_KIND = {
  READ_FILE: "read_file",
  DIFF_CHECKOUT: "diff_checkout",
  PROBE_FILE: "probe_file",
  UPLOAD_FILE: "upload_file",
  FETCH_FILE: "fetch_file",
} as const;

export type DeviceAgentRequestKind =
  (typeof DEVICE_AGENT_REQUEST_KIND)[keyof typeof DEVICE_AGENT_REQUEST_KIND];

export const DEVICE_CAPABILITY = {
  DISCARD: "discard",
  GITHUB_SIGN_IN: "github-sign-in",
  PERMISSION_MODES: "permission-modes",
  RESTORE_CHECKOUT: "restore-checkout",
  DIFF_CHECKOUT: "diff-checkout",
  KEEPS_IDENTITY: "keeps-identity",
  SCRUBBED_ACCOUNT_CREDENTIALS: "account-credentials",
  ACCOUNT_CREDENTIALS: "account-credentials-full-access",
  UPLOAD_FILE: "upload-file",
  FETCH_FILE: "fetch-file",
  FILE_IMAGES: "file-images",
  RUNS_VMS: "runs-vms",
  VM_SEEDS: "vm-seeds",
  REPOSITORY_WORKTREES: "repository-worktrees",
} as const;

export type DeviceCapability = (typeof DEVICE_CAPABILITY)[keyof typeof DEVICE_CAPABILITY];

export const DEVICE_VMS_UNAVAILABLE = {
  NO_KVM: "no-kvm",
  KVM_NOT_OPENABLE: "kvm-not-openable",
  SMOLVM_FAILED: "smolvm-failed",
  BOOT_FAILED: "boot-failed",
  ROOT_LINUX: "root-linux",
  UNSUPPORTED_PLATFORM: "unsupported-platform",
} as const;

export type DeviceVmsUnavailable =
  (typeof DEVICE_VMS_UNAVAILABLE)[keyof typeof DEVICE_VMS_UNAVAILABLE];

export const deviceVmsUnavailableSchema = EffectSchema.Literals(
  Object.values(DEVICE_VMS_UNAVAILABLE),
);

export const DEVICE_VMS_UNAVAILABLE_WHY = {
  [DEVICE_VMS_UNAVAILABLE.NO_KVM]: "it has no hypervisor",
  [DEVICE_VMS_UNAVAILABLE.KVM_NOT_OPENABLE]: "its hypervisor could not be opened",
  [DEVICE_VMS_UNAVAILABLE.SMOLVM_FAILED]: "smolvm could not start",
  [DEVICE_VMS_UNAVAILABLE.BOOT_FAILED]: "a test VM did not boot",
  [DEVICE_VMS_UNAVAILABLE.ROOT_LINUX]: "its host runs as root, which smolvm runs no VMs for",
  [DEVICE_VMS_UNAVAILABLE.UNSUPPORTED_PLATFORM]: "smolvm runs no VMs on its platform, such as WSL",
} as const satisfies Record<DeviceVmsUnavailable, string>;

export const DEVICE_AGENT_LINE_CAPABILITY: Partial<Record<DeviceAgentLineKind, DeviceCapability>> =
  {
    [DEVICE_AGENT_LINE_KIND.DISCARD]: DEVICE_CAPABILITY.DISCARD,
  };

export type DeviceSetup = (typeof DEVICE_SETUP)[keyof typeof DEVICE_SETUP];

export const deviceSetupSchema = EffectSchema.Literals(Object.values(DEVICE_SETUP));

export const HOST_UPDATE = {
  WAITING: "waiting",
  UPDATING: "updating",
  FAILED: "failed",
} as const;

export type HostUpdate = (typeof HOST_UPDATE)[keyof typeof HOST_UPDATE];

export const hostUpdateSchema = EffectSchema.Literals(Object.values(HOST_UPDATE));

export const HOST_UPDATE_FAILURE_MAX_CHARS = 200;

export { DEVICE_ARCH, type DeviceArch };

export const DEVICE_MODEL_MAX_CHARS = 200;

export const deviceMachineFields = {
  machineId: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isPattern(/^[0-9a-f]{64}$/u)),
  ),
  model: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(DEVICE_MODEL_MAX_CHARS),
    ),
  ),
};

export const machineSignUpFields = {
  name: EffectSchema.String.check(EffectSchema.isMinLength(1), EffectSchema.isMaxLength(200)),
  platform: EffectSchema.Literals(Object.values(DEVICE_PLATFORM)),
  arch: EffectSchema.Literals(Object.values(DEVICE_ARCH)),
};

const deviceMachineSchema = EffectSchema.Struct(deviceMachineFields);

export type DeviceMachine = typeof deviceMachineSchema.Type;

export const deviceAgentObjectSchema = EffectSchema.Record(
  EffectSchema.String,
  EffectSchema.Unknown,
);

export type DeviceAgentObject = typeof deviceAgentObjectSchema.Type;

const deviceAgentDiffAnswerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.DIFF_CHECKOUT),
  exit: EffectSchema.Int,
  diff: EffectSchema.String.check(EffectSchema.isMaxLength(DEVICE_AGENT_BOUNDS.MAX_DIFF_CHARS)),
});

const deviceAgentUploadAnswerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.UPLOAD_FILE),
  uploaded: EffectSchema.Boolean,
});

const deviceAgentFetchAnswerSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.FETCH_FILE),
  fetched: EffectSchema.Boolean,
});

const deviceAgentProbeFields = {
  kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.PROBE_FILE),
  size: EffectSchema.NullOr(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0))),
};

export const deviceAgentAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({
    kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.READ_FILE),
    bytes: EffectSchema.NullOr(
      EffectSchema.Uint8Array.check(
        EffectSchema.isMaxLength(DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES + 1),
      ),
    ),
  }),
  deviceAgentDiffAnswerSchema,
  EffectSchema.Struct({
    ...deviceAgentProbeFields,
    head: EffectSchema.Uint8Array.check(
      EffectSchema.isMaxLength(DEVICE_AGENT_BOUNDS.MAX_PROBE_HEAD_BYTES),
    ),
  }),
  deviceAgentUploadAnswerSchema,
  deviceAgentFetchAnswerSchema,
]);

export type DeviceAgentAnswer = typeof deviceAgentAnswerSchema.Type;

const DEVICE_AGENT_ROOT = {
  SHARED_FILES: "vespin",
  ATTACHMENTS: "attachments",
} as const;

export interface DeviceAgentLayout {
  readonly folder: string;
  readonly checkoutPath: string;
  readonly attachments: string;
  readonly sharedFiles: string;
}

export interface DeviceAgentRoots {
  readonly agentsFolder: string;
  readonly tempFolder: string;
  readonly attachmentsFolder: string;
}

function under(parent: string, child: string): string {
  let end = parent.length;

  while (end > 1 && parent[end - 1] === "/") end -= 1;

  return [parent.slice(0, end), child].join("/");
}

export function deviceAgentsFolder(home: string): string {
  return under(home, DEVICE_AGENT_FOLDER.ROOT);
}

export function deviceAgentTempFolder(machineTemp: string): string {
  return under(machineTemp, DEVICE_AGENT_ROOT.SHARED_FILES);
}

export function deviceAgentAttachmentsFolder(stateRoot: string): string {
  return under(stateRoot, DEVICE_AGENT_ROOT.ATTACHMENTS);
}

export function deviceAgentRepositoryPath(folder: string, repository: string): string {
  return [folder, repository.toLowerCase()].join("/");
}

export function deviceAgentCheckoutPaths(
  home: string,
  agentId: string,
  repository: string | undefined,
): readonly string[] {
  const folder = [deviceAgentsFolder(home), agentId].join("/");

  return [
    ...(repository === undefined ? [] : [deviceAgentRepositoryPath(folder, repository)]),
    [folder, DEVICE_AGENT_FOLDER.REPOSITORY].join("/"),
  ];
}

export function deviceAgentLayoutIn(roots: DeviceAgentRoots, agentId: string): DeviceAgentLayout {
  const folder = [roots.agentsFolder, agentId].join("/");

  return {
    folder,
    checkoutPath: [folder, DEVICE_AGENT_FOLDER.REPOSITORY].join("/"),
    attachments: [roots.attachmentsFolder, agentId].join("/"),
    sharedFiles: [roots.tempFolder, agentId].join("/"),
  };
}

const macPath = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.makeFilter((path: string) => path.startsWith("/") || "an absolute path"),
);

const deviceAgentWorkspaceSchema = EffectSchema.Struct({
  cwd: macPath,
  repositories: EffectSchema.Array(
    EffectSchema.Struct({
      repository: githubRepositoryFullNameSchema,
      branch: EffectSchema.NullOr(EffectSchema.String),
    }),
  ),
});

export type DeviceAgentWorkspace = typeof deviceAgentWorkspaceSchema.Type;

export const deviceAgentLaunchPayloadSchema = EffectSchema.Struct({
  checkoutPath: macPath,
  repository: EffectSchema.NullOr(EffectSchema.String),
  startBranch: EffectSchema.NullOr(EffectSchema.String),
  defaultBranch: EffectSchema.optionalKey(EffectSchema.String),
  firstSequence: EffectSchema.Int,
  fingerprint: EffectSchema.optionalKey(EffectSchema.String),
  identity: EffectSchema.optionalKey(checkoutIdentitySchema),
  workspace: EffectSchema.optionalKey(deviceAgentWorkspaceSchema),
});

export type DeviceAgentLaunchPayload = typeof deviceAgentLaunchPayloadSchema.Type;

export const deviceAgentStdinPayloadSchema = EffectSchema.Struct({ text: EffectSchema.String });

const deviceAgentFileSchema = EffectSchema.Struct({
  path: macPath,
  mode: EffectSchema.Int,
  contents: EffectSchema.Uint8ArrayFromBase64,
});

export const deviceAgentFilesPayloadSchema = EffectSchema.Struct({
  files: EffectSchema.Array(deviceAgentFileSchema),
});

export const deviceAgentLaunchSecretsSchema = EffectSchema.Struct({
  env: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
  stdin: EffectSchema.String,
});

export type DeviceAgentLaunchSecrets = typeof deviceAgentLaunchSecretsSchema.Type;

const lineKind = EffectSchema.String;

const requestKind = itemKind(EffectSchema.Literals(Object.values(DEVICE_AGENT_REQUEST_KIND)));

const deviceAgentLineSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  agentId: wireUuidSchema,
  seq: EffectSchema.Int,
  kind: lineKind,
  payload: deviceAgentObjectSchema,
});

export type DeviceAgentLine = typeof deviceAgentLineSchema.Type;

const deviceAgentRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  agentId: wireUuidSchema,
  kind: requestKind,
  args: deviceAgentObjectSchema,
});

export type DeviceAgentRequest = typeof deviceAgentRequestSchema.Type;

export const deviceAgentReadArgsSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  maxBytes: EffectSchema.Int,
});

export const deviceAgentDiffArgsSchema = EffectSchema.Struct({
  from: EffectSchema.String,
  to: EffectSchema.NullOr(EffectSchema.String),
  repository: EffectSchema.optionalKey(githubRepositoryFullNameSchema),
});

export const deviceAgentProbeArgsSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  headBytes: EffectSchema.Int,
});

export const deviceAgentUploadArgsSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  url: EffectSchema.String,
  headers: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
});

export const deviceAgentFetchArgsSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  url: EffectSchema.String,
  mode: EffectSchema.Int,
  byteCount: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
});

const deviceField = { deviceId: wireUuidSchema };

export const deviceAgentRegisterRequestSchema = EffectSchema.Struct({
  ...deviceField,
  ...machineSignUpFields,
  ...deviceMachineFields,
  home: macPath,
  agentsFolder: EffectSchema.optionalKey(macPath),
  tempFolder: macPath,
  attachmentsFolder: macPath,
  claudeExecutable: macPath,
  codexExecutable: EffectSchema.optionalKey(macPath),
  cursorSdk: EffectSchema.optionalKey(macPath),
  agyExecutable: EffectSchema.optionalKey(macPath),
  capabilities: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(Object.values(DEVICE_CAPABILITY))).check(
      EffectSchema.isMaxLength(16),
    ),
  ),
  setup: EffectSchema.optionalKey(deviceSetupSchema),
  setupFailure: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(DEVICE_SETUP_FAILURE_MAX_CHARS),
    ),
  ),
  vmsUnavailable: EffectSchema.optionalKey(deviceVmsUnavailableSchema),
});

export const deviceAgentDeviceRequestSchema = EffectSchema.Struct(deviceField);

export const deviceAgentBeatRequestSchema = EffectSchema.Struct({
  ...deviceField,
  update: EffectSchema.optionalKey(hostUpdateSchema),
  updateFailure: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(HOST_UPDATE_FAILURE_MAX_CHARS),
    ),
  ),
});

export const deviceAgentClaimRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
  claimToken: EffectSchema.optionalKey(wireUuidSchema),
});

export const deviceAgentSettleRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
  exitCode: EffectSchema.optionalKey(EffectSchema.Int),
  unstarted: EffectSchema.optionalKey(
    EffectSchema.Literals(Object.values(DEVICE_LAUNCH_UNSTARTED)),
  ),
});

export const deviceAgentStepRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
  step: EffectSchema.Literals(DEVICE_LAUNCH_STEPS),
});

export const deviceAgentAnswerRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
  answer: EffectSchema.Union([
    EffectSchema.Struct({
      kind: EffectSchema.Literal(DEVICE_AGENT_REQUEST_KIND.READ_FILE),
      bytes: EffectSchema.NullOr(
        EffectSchema.Uint8ArrayFromBase64.check(
          EffectSchema.isMaxLength(DEVICE_AGENT_BOUNDS.MAX_ANSWER_BYTES + 1),
        ),
      ),
    }),
    deviceAgentDiffAnswerSchema,
    EffectSchema.Struct({
      ...deviceAgentProbeFields,
      head: EffectSchema.Uint8ArrayFromBase64.check(
        EffectSchema.isMaxLength(DEVICE_AGENT_BOUNDS.MAX_PROBE_HEAD_BYTES),
      ),
    }),
    deviceAgentUploadAnswerSchema,
    deviceAgentFetchAnswerSchema,
  ]),
});

export const deviceAgentDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

const sha256HexSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9a-f]{64}$/u));

const deviceAgentReleaseSchema = EffectSchema.Struct({
  version: EffectSchema.String.check(EffectSchema.isMinLength(1), EffectSchema.isMaxLength(32)),
  sha256: EffectSchema.Struct({
    [HOST_TARGET.LINUX_X64]: sha256HexSchema,
    [HOST_TARGET.LINUX_ARM64]: sha256HexSchema,
    [HOST_TARGET.DARWIN_ARM64]: EffectSchema.optionalKey(sha256HexSchema),
  }),
});

export type DeviceAgentRelease = typeof deviceAgentReleaseSchema.Type;

export const deviceAgentBeatAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
  openLaunches: EffectSchema.Array(wireUuidSchema),
  release: EffectSchema.optionalKey(deviceAgentReleaseSchema),
});

export const deviceAgentLinesAnswerSchema = EffectSchema.Struct({
  lines: EffectSchema.Array(deviceAgentLineSchema),
});

export const deviceAgentLineClaimAnswerSchema = EffectSchema.Struct({
  line: deviceAgentLineSchema,
  secrets: EffectSchema.optionalKey(deviceAgentLaunchSecretsSchema),
  secretsGone: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export const deviceAgentRequestsAnswerSchema = EffectSchema.Struct({
  requests: arrayReadingKnown(deviceAgentRequestSchema),
});

export const deviceAgentRequestClaimAnswerSchema = EffectSchema.Struct({
  request: optionalReadingUnknown(deviceAgentRequestSchema),
});
