import { Schema as EffectSchema } from "effect";
import { arrayReadingKnown, literalsReadingUnknown } from "../lenient-read.js";
import { DEVICE_ARCH } from "../sandbox-provider.js";
import { wireUuidSchema } from "../wire-uuid.js";
import { deviceAgentObjectSchema } from "./device-agent-wire.js";

export const SANDBOX_REQUEST_BOUNDS = {
  NAME_CHARS: 200,
  REASON_CHARS: 2_000,
  MAX_OUTPUT_CHARS: 350_000,
  ANSWER_BODY_BYTES: 4_400_000,
  MAX_FILES_BYTES: 3 * 1024 * 1024,
  CLAIM_ARGS_BYTES: 4_400_000,
  MAX_LISTED: 1_000,
  PATH_CHARS: 4_096,
  CREATE_DEADLINE_MS: 30 * 60_000,
  MAX_FILES_DECODED_BYTES: 64 * 1024 * 1024,
  STDIN_FRAME_BYTES: 512 * 1024,
} as const;

const LONE_SURROGATE = /\p{Cs}/u;

export const SANDBOX_FILE_ENCODING = {
  ZSTD: "zstd",
} as const;

export const SANDBOX_IMAGE_REPOSITORY = "ghcr.io/reviewstage/agent-image";

export const SANDBOX_SEED = {
  EMPTY_BASE: "vespin-seed-empty-v1.qcow2",
  BASE_SUFFIX: ".qcow2",
  BASE_CHARS: 120,
} as const;

export const SANDBOX_REQUEST_KIND = {
  CREATE: "create",
  START: "start",
  STOP: "stop",
  PAUSE: "pause",
  RESUME: "resume",
  DELETE: "delete",
  GET: "get",
  RUN: "run",
  START_COMMAND: "start_command",
  WRITE_STDIN: "write_stdin",
  COMMAND_EXIT: "command_exit",
  STDERR_TAIL: "stderr_tail",
  KILL: "kill",
  WRITE_FILES: "write_files",
  SET_BRANCH_POINT: "set_branch_point",
  REPORT: "report",
  PUBLISH_SEED: "publish_seed",
  DELETE_SEED: "delete_seed",
} as const;

export type SandboxRequestKind = (typeof SANDBOX_REQUEST_KIND)[keyof typeof SANDBOX_REQUEST_KIND];

export const SANDBOX_REQUEST_KINDS: readonly SandboxRequestKind[] =
  Object.values(SANDBOX_REQUEST_KIND);

const SANDBOX_REQUEST_UNKNOWN_KIND = "unknown";

export const SANDBOX_VM_STATE = {
  RUNNING: "running",
  STOPPED: "stopped",
  PAUSED: "paused",
  MISSING: "missing",
} as const;

export const SANDBOX_VM_WANTED = {
  RUNNING: "running",
  STOPPED: "stopped",
  DELETED: "deleted",
} as const;

export const SANDBOX_VM_WANTED_UNKNOWN = "unknown";

export type SandboxVmWanted =
  | (typeof SANDBOX_VM_WANTED)[keyof typeof SANDBOX_VM_WANTED]
  | typeof SANDBOX_VM_WANTED_UNKNOWN;

export const SANDBOX_FAILURE_CODE = {
  SMOLVM_UNANSWERED: "smolvm_unanswered",
  SMOLVM_REFUSED: "smolvm_refused",
  ARGUMENTS_UNREAD: "arguments_unread",
  CREATE_DEADLINE: "create_deadline",
  IMAGE_DOWNLOADING: "image_downloading",
  IMAGE_UNDOWNLOADED: "image_undownloaded",
  VM_VANISHED: "vm_vanished",
  NO_COMMAND: "no_command",
  COMMAND_ENDED: "command_ended",
  COMMAND_FAILED: "command_failed",
  OWNER_UNREAD: "owner_unread",
  OUTPUT_UNFOLLOWED: "output_unfollowed",
  VM_LEFT: "vm_left",
  FILES_UNDECODED: "files_undecoded",
  STDIN_UNAPPLIED: "stdin_unapplied",
  PAUSE_HELD: "pause_held",
  PAUSE_UNSETTLED: "pause_unsettled",
  EGRESS_UNRULED: "egress_unruled",
  PATH_DOTTED: "path_dotted",
  SEED_IN_USE: "seed_in_use",
  SEED_UNWRITTEN: "seed_unwritten",
  STEP_EXITED: "step_exited",
  UNKNOWN: "unknown",
} as const;

export type SandboxFailureCode = (typeof SANDBOX_FAILURE_CODE)[keyof typeof SANDBOX_FAILURE_CODE];

export const SANDBOX_OUTCOME = {
  DONE: "done",
  UNSUPPORTED: "unsupported",
  FAILED: "failed",
  MISSING: "missing",
} as const;

export const sandboxNameSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.NAME_CHARS),
);

const vmPath = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.PATH_CHARS),
  EffectSchema.makeFilter((path: string) => path.startsWith("/") || "an absolute path"),
  EffectSchema.makeFilter((path: string) => !LONE_SURROGATE.test(path) || "well-formed UTF-16"),
);

const seedBaseSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(SANDBOX_SEED.BASE_CHARS),
  EffectSchema.isPattern(/^[a-z0-9][a-z0-9-]*\.qcow2$/u),
);

const seedSchema = EffectSchema.Struct({ base: seedBaseSchema, mountPath: vmPath });

const userNameSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[a-z_][a-z0-9_-]*$/u));

const imageDigestSchema = EffectSchema.String.check(
  EffectSchema.isPattern(/^sha256:[0-9a-f]{64}$/u),
);

const positiveInt = EffectSchema.Int.check(EffectSchema.isGreaterThan(0));

const environmentSchema = EffectSchema.Record(EffectSchema.String, EffectSchema.String);

const commandLineSchema = EffectSchema.Array(EffectSchema.String).check(
  EffectSchema.isMinLength(1),
);

const outputSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.MAX_OUTPUT_CHARS),
);

const nothing = {};

const commandIdField = { commandId: wireUuidSchema };

const sessionField = {
  session: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.NAME_CHARS),
    ),
  ),
};

function request<const Kind extends SandboxRequestKind, Fields extends EffectSchema.Struct.Fields>(
  kind: Kind,
  args: Fields,
) {
  return EffectSchema.Struct({
    kind: EffectSchema.Literal(kind),
    args: EffectSchema.Struct(args),
  });
}

function answer<const Kind extends SandboxRequestKind, Fields extends EffectSchema.Struct.Fields>(
  kind: Kind,
  fields: Fields,
) {
  return EffectSchema.Struct({ kind: EffectSchema.Literal(kind), ...fields });
}

const sandboxFileSchema = EffectSchema.Struct({
  path: vmPath,
  contents: EffectSchema.Uint8ArrayFromBase64,
  encoding: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(SANDBOX_FILE_ENCODING))),
  mode: EffectSchema.Int,
  owner: userNameSchema,
});

const encodedFiles = EffectSchema.encodeSync(EffectSchema.Array(sandboxFileSchema));

const utf8 = new TextEncoder();

function claimBytesOf(files: ReadonlyArray<typeof sandboxFileSchema.Type>): number {
  return utf8.encode(JSON.stringify(encodedFiles(files))).length;
}

function listedAtMost<S extends EffectSchema.Top>(item: S) {
  return EffectSchema.Array(item).check(
    EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.MAX_LISTED),
  );
}

export type SandboxFile = typeof sandboxFileSchema.Type;

const filesBytes = (files: ReadonlyArray<{ readonly contents: Uint8Array }>) =>
  files.reduce((total, file) => total + file.contents.length, 0);

const FILES_OVER_LIMIT = "files over the claim's size limit";

const heldVmSchema = EffectSchema.Struct({
  name: sandboxNameSchema,
  state: EffectSchema.Literals([
    SANDBOX_VM_STATE.RUNNING,
    SANDBOX_VM_STATE.STOPPED,
    SANDBOX_VM_STATE.PAUSED,
  ]),
  branches: EffectSchema.optionalKey(EffectSchema.Int),
});

const wantedVmSchema = EffectSchema.Struct({
  name: sandboxNameSchema,
  state: literalsReadingUnknown(
    [...Object.values(SANDBOX_VM_WANTED), SANDBOX_VM_WANTED_UNKNOWN],
    SANDBOX_VM_WANTED_UNKNOWN,
  ),
});

export type HeldVm = typeof heldVmSchema.Type;

export type WantedVm = typeof wantedVmSchema.Type;

export const sandboxRequestSchema = EffectSchema.Union([
  request(SANDBOX_REQUEST_KIND.CREATE, {
    image: imageDigestSchema,
    vcpus: positiveInt,
    memoryMib: positiveInt,
    user: userNameSchema,
    homeFolders: EffectSchema.Array(vmPath),
    tags: environmentSchema,
    source: EffectSchema.optionalKey(sandboxNameSchema),
    branchable: EffectSchema.Boolean,
    env: EffectSchema.optionalKey(environmentSchema),
    seed: EffectSchema.optionalKey(seedSchema),
  }),
  request(SANDBOX_REQUEST_KIND.START, nothing),
  request(SANDBOX_REQUEST_KIND.STOP, nothing),
  request(SANDBOX_REQUEST_KIND.PAUSE, nothing),
  request(SANDBOX_REQUEST_KIND.RESUME, nothing),
  request(SANDBOX_REQUEST_KIND.DELETE, nothing),
  request(SANDBOX_REQUEST_KIND.GET, nothing),
  request(SANDBOX_REQUEST_KIND.RUN, {
    command: commandLineSchema,
    user: userNameSchema,
    env: environmentSchema,
    cwd: EffectSchema.optionalKey(vmPath),
    timeoutMs: positiveInt,
  }),
  request(SANDBOX_REQUEST_KIND.START_COMMAND, {
    ...commandIdField,
    command: commandLineSchema,
    user: userNameSchema,
    env: environmentSchema,
    cwd: EffectSchema.optionalKey(vmPath),
  }),
  request(SANDBOX_REQUEST_KIND.WRITE_STDIN, {
    ...commandIdField,
    writeId: wireUuidSchema,
    data: EffectSchema.Uint8ArrayFromBase64.check(
      EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.STDIN_FRAME_BYTES),
    ),
  }),
  request(SANDBOX_REQUEST_KIND.COMMAND_EXIT, {
    ...commandIdField,
    waitMs: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  }),
  request(SANDBOX_REQUEST_KIND.STDERR_TAIL, { ...commandIdField, maxBytes: positiveInt }),
  request(SANDBOX_REQUEST_KIND.KILL, commandIdField),
  request(SANDBOX_REQUEST_KIND.WRITE_FILES, {
    files: EffectSchema.Array(sandboxFileSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.MAX_LISTED),
      EffectSchema.makeFilter(
        (files: ReadonlyArray<{ readonly contents: Uint8Array }>) =>
          filesBytes(files) <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES || FILES_OVER_LIMIT,
      ),
      EffectSchema.makeFilter(
        (files: ReadonlyArray<typeof sandboxFileSchema.Type>) =>
          claimBytesOf(files) <= SANDBOX_REQUEST_BOUNDS.CLAIM_ARGS_BYTES ||
          "files whose claim is over its size limit",
      ),
    ),
  }),
  request(SANDBOX_REQUEST_KIND.SET_BRANCH_POINT, nothing),
  request(SANDBOX_REQUEST_KIND.REPORT, { vms: listedAtMost(heldVmSchema) }),
  request(SANDBOX_REQUEST_KIND.PUBLISH_SEED, { base: seedBaseSchema }),
  request(SANDBOX_REQUEST_KIND.DELETE_SEED, { base: seedBaseSchema }),
]);

export type SandboxRequest = typeof sandboxRequestSchema.Type;

const sandboxAnswerSchema = EffectSchema.Union([
  answer(SANDBOX_REQUEST_KIND.CREATE, {
    arch: EffectSchema.Literals(Object.values(DEVICE_ARCH)),
    ...sessionField,
  }),
  answer(SANDBOX_REQUEST_KIND.START, sessionField),
  answer(SANDBOX_REQUEST_KIND.STOP, nothing),
  answer(SANDBOX_REQUEST_KIND.PAUSE, nothing),
  answer(SANDBOX_REQUEST_KIND.RESUME, {
    ...sessionField,
    restarted: EffectSchema.optionalKey(EffectSchema.Boolean),
  }),
  answer(SANDBOX_REQUEST_KIND.DELETE, nothing),
  answer(SANDBOX_REQUEST_KIND.GET, {
    state: EffectSchema.Literals(Object.values(SANDBOX_VM_STATE)),
    arch: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(DEVICE_ARCH))),
    ...sessionField,
  }),
  answer(SANDBOX_REQUEST_KIND.RUN, {
    exitCode: EffectSchema.Int,
    stdout: outputSchema,
    stderr: outputSchema,
  }),
  answer(SANDBOX_REQUEST_KIND.START_COMMAND, nothing),
  answer(SANDBOX_REQUEST_KIND.WRITE_STDIN, nothing),
  answer(SANDBOX_REQUEST_KIND.COMMAND_EXIT, { exitCode: EffectSchema.NullOr(EffectSchema.Int) }),
  answer(SANDBOX_REQUEST_KIND.STDERR_TAIL, { stderr: outputSchema }),
  answer(SANDBOX_REQUEST_KIND.KILL, nothing),
  answer(SANDBOX_REQUEST_KIND.WRITE_FILES, nothing),
  answer(SANDBOX_REQUEST_KIND.SET_BRANCH_POINT, nothing),
  answer(SANDBOX_REQUEST_KIND.REPORT, { wanted: listedAtMost(wantedVmSchema) }),
  answer(SANDBOX_REQUEST_KIND.PUBLISH_SEED, {
    sizeBytes: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  }),
  answer(SANDBOX_REQUEST_KIND.DELETE_SEED, nothing),
]);

const unsupportedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SANDBOX_OUTCOME.UNSUPPORTED),
});

const missingSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SANDBOX_OUTCOME.MISSING),
});

const failedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SANDBOX_OUTCOME.FAILED),
  code: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(SANDBOX_FAILURE_CODE), SANDBOX_FAILURE_CODE.UNKNOWN),
  ),
  reason: EffectSchema.String.check(EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.REASON_CHARS)),
});

export type SandboxAnswer = typeof sandboxAnswerSchema.Type;

export const sandboxOutcomeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    outcome: EffectSchema.Literal(SANDBOX_OUTCOME.DONE),
    answer: sandboxAnswerSchema,
  }),
  unsupportedSchema,
  failedSchema,
  missingSchema,
]);

export type SandboxOutcome = typeof sandboxOutcomeSchema.Type;

const sandboxRequestKindRead = literalsReadingUnknown(
  [...SANDBOX_REQUEST_KINDS, SANDBOX_REQUEST_UNKNOWN_KIND],
  SANDBOX_REQUEST_UNKNOWN_KIND,
);

const waitingSandboxRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  sandboxName: sandboxNameSchema,
  kind: sandboxRequestKindRead,
});

export type WaitingSandboxRequest = typeof waitingSandboxRequestSchema.Type;

const claimedSandboxRequestSchema = EffectSchema.Struct({
  ...waitingSandboxRequestSchema.fields,
  args: deviceAgentObjectSchema,
});

export type ClaimedSandboxRequest = typeof claimedSandboxRequestSchema.Type;

const deviceField = { deviceId: wireUuidSchema };

export const sandboxRequestsAnswerSchema = EffectSchema.Struct({
  requests: arrayReadingKnown(waitingSandboxRequestSchema),
});

export const sandboxRequestClaimRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
});

export const sandboxRequestClaimAnswerSchema = EffectSchema.Struct({
  request: claimedSandboxRequestSchema,
});

export const sandboxRequestAnswerRequestSchema = EffectSchema.Struct({
  ...deviceField,
  id: wireUuidSchema,
  outcome: sandboxOutcomeSchema,
});

export const sandboxReportRequestSchema = EffectSchema.Struct({
  ...deviceField,
  vms: listedAtMost(heldVmSchema),
});

export const sandboxReportAnswerSchema = EffectSchema.Struct({
  wanted: listedAtMost(wantedVmSchema),
});
