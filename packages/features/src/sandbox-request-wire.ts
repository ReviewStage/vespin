import { arrayReadingKnown, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { DEVICE_ARCH, deviceAgentObjectSchema } from "./device-agent-wire.js";
import { wireUuidSchema } from "./service-wire.js";

export const SANDBOX_REQUEST_BOUNDS = {
  NAME_CHARS: 200,
  REASON_CHARS: 2_000,
  MAX_OUTPUT_CHARS: 350_000,
  ANSWER_BODY_BYTES: 4_400_000,
  MAX_FILES_BYTES: 3 * 1024 * 1024,
  MAX_FILE_DECODED_BYTES: 64 * 1024 * 1024,
  MAX_BATCH_STEPS: 32,
} as const;

export const SANDBOX_FILE_ENCODING = {
  ZSTD: "zstd",
} as const;

export const SANDBOX_IMAGE_REPOSITORY = "ghcr.io/reviewstage/agent-image";

export const SANDBOX_REQUEST_KIND = {
  CREATE: "create",
  START: "start",
  STOP: "stop",
  DELETE: "delete",
  GET: "get",
  RUN: "run",
  START_COMMAND: "start_command",
  WRITE_STDIN: "write_stdin",
  COMMAND_EXIT: "command_exit",
  STDERR_TAIL: "stderr_tail",
  KILL: "kill",
  WRITE_FILES: "write_files",
  SET_CREDENTIALS: "set_credentials",
  SET_BRANCH_POINT: "set_branch_point",
  REPORT: "report",
  BATCH: "batch",
} as const;

export type SandboxRequestKind = (typeof SANDBOX_REQUEST_KIND)[keyof typeof SANDBOX_REQUEST_KIND];

export const SANDBOX_REQUEST_KINDS: readonly SandboxRequestKind[] =
  Object.values(SANDBOX_REQUEST_KIND);

const SANDBOX_REQUEST_UNKNOWN_KIND = "unknown";

export const SANDBOX_VM_STATE = {
  RUNNING: "running",
  STOPPED: "stopped",
  MISSING: "missing",
} as const;

export const SANDBOX_VM_WANTED = {
  RUNNING: "running",
  STOPPED: "stopped",
  DELETED: "deleted",
} as const;

export const SANDBOX_OUTCOME = {
  DONE: "done",
  UNSUPPORTED: "unsupported",
  FAILED: "failed",
} as const;

export const sandboxNameSchema = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.NAME_CHARS),
);

const vmPath = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.makeFilter((path: string) => path.startsWith("/") || "an absolute path"),
);

const userNameSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[a-z_][a-z0-9_-]*$/u));

export const sandboxImageDigestSchema = EffectSchema.String.check(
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

const credentialTargetFields = {
  host: EffectSchema.String.check(EffectSchema.isMinLength(1)),
  header: EffectSchema.String.check(EffectSchema.isMinLength(1)),
};

const credentialTargetSchema = EffectSchema.Struct(credentialTargetFields);

export const sandboxCredentialBindingSchema = EffectSchema.Struct({
  ...credentialTargetFields,
  placeholder: EffectSchema.optionalKey(EffectSchema.String.check(EffectSchema.isMinLength(1))),
  value: EffectSchema.String,
});

export type SandboxCredentialBinding = typeof sandboxCredentialBindingSchema.Type;

const sandboxFileSchema = EffectSchema.Struct({
  path: vmPath,
  contents: EffectSchema.Uint8ArrayFromBase64,
  encoding: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(SANDBOX_FILE_ENCODING))),
  mode: EffectSchema.Int,
  owner: userNameSchema,
});

export type SandboxFile = typeof sandboxFileSchema.Type;

const filesBytes = (files: ReadonlyArray<{ readonly contents: Uint8Array }>) =>
  files.reduce((total, file) => total + file.contents.length, 0);

const FILES_OVER_LIMIT = "files over the claim's size limit";

const heldVmSchema = EffectSchema.Struct({
  name: sandboxNameSchema,
  state: EffectSchema.Literals([SANDBOX_VM_STATE.RUNNING, SANDBOX_VM_STATE.STOPPED]),
  branches: EffectSchema.optionalKey(EffectSchema.Int),
});

const wantedVmSchema = EffectSchema.Struct({
  name: sandboxNameSchema,
  state: EffectSchema.Literals(Object.values(SANDBOX_VM_WANTED)),
});

const sandboxStepSchema = EffectSchema.Union([
  request(SANDBOX_REQUEST_KIND.CREATE, {
    image: sandboxImageDigestSchema,
    vcpus: positiveInt,
    memoryMib: positiveInt,
    user: userNameSchema,
    homeFolders: EffectSchema.Array(vmPath),
    credentialBindings: EffectSchema.optionalKey(EffectSchema.Array(credentialTargetSchema)),
    tags: environmentSchema,
    source: EffectSchema.optionalKey(sandboxNameSchema),
    branchable: EffectSchema.Boolean,
  }),
  request(SANDBOX_REQUEST_KIND.START, nothing),
  request(SANDBOX_REQUEST_KIND.STOP, nothing),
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
    data: EffectSchema.Uint8ArrayFromBase64,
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
      EffectSchema.makeFilter(
        (files: ReadonlyArray<{ readonly contents: Uint8Array }>) =>
          filesBytes(files) <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES || FILES_OVER_LIMIT,
      ),
    ),
  }),
  request(SANDBOX_REQUEST_KIND.SET_CREDENTIALS, {
    bindings: EffectSchema.Array(sandboxCredentialBindingSchema),
  }),
  request(SANDBOX_REQUEST_KIND.SET_BRANCH_POINT, nothing),
  request(SANDBOX_REQUEST_KIND.REPORT, { vms: EffectSchema.Array(heldVmSchema) }),
]);

export type SandboxStep = typeof sandboxStepSchema.Type;

export const sandboxRequestSchema = EffectSchema.Union([
  ...sandboxStepSchema.members,
  request(SANDBOX_REQUEST_KIND.BATCH, {
    steps: EffectSchema.Array(sandboxStepSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.MAX_BATCH_STEPS),
      EffectSchema.makeFilter(
        (steps: readonly SandboxStep[]) =>
          filesBytes(
            steps.flatMap((step) =>
              step.kind === SANDBOX_REQUEST_KIND.WRITE_FILES ? step.args.files : [],
            ),
          ) <= SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES || FILES_OVER_LIMIT,
      ),
    ),
  }),
]);

export type SandboxRequest = typeof sandboxRequestSchema.Type;

const stepAnswerSchema = EffectSchema.Union([
  answer(SANDBOX_REQUEST_KIND.CREATE, { arch: EffectSchema.Literals(Object.values(DEVICE_ARCH)) }),
  answer(SANDBOX_REQUEST_KIND.START, nothing),
  answer(SANDBOX_REQUEST_KIND.STOP, nothing),
  answer(SANDBOX_REQUEST_KIND.DELETE, nothing),
  answer(SANDBOX_REQUEST_KIND.GET, {
    state: EffectSchema.Literals(Object.values(SANDBOX_VM_STATE)),
    arch: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(DEVICE_ARCH))),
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
  answer(SANDBOX_REQUEST_KIND.SET_CREDENTIALS, nothing),
  answer(SANDBOX_REQUEST_KIND.SET_BRANCH_POINT, nothing),
  answer(SANDBOX_REQUEST_KIND.REPORT, { wanted: EffectSchema.Array(wantedVmSchema) }),
]);

const unsupportedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SANDBOX_OUTCOME.UNSUPPORTED),
});

const failedSchema = EffectSchema.Struct({
  outcome: EffectSchema.Literal(SANDBOX_OUTCOME.FAILED),
  reason: EffectSchema.String.check(EffectSchema.isMaxLength(SANDBOX_REQUEST_BOUNDS.REASON_CHARS)),
});

const stepOutcomeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    outcome: EffectSchema.Literal(SANDBOX_OUTCOME.DONE),
    answer: stepAnswerSchema,
  }),
  unsupportedSchema,
  failedSchema,
]);

export type SandboxStepOutcome = typeof stepOutcomeSchema.Type;

const sandboxAnswerSchema = EffectSchema.Union([
  ...stepAnswerSchema.members,
  answer(SANDBOX_REQUEST_KIND.BATCH, { outcomes: EffectSchema.Array(stepOutcomeSchema) }),
]);

export type SandboxAnswer = typeof sandboxAnswerSchema.Type;

export const sandboxOutcomeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    outcome: EffectSchema.Literal(SANDBOX_OUTCOME.DONE),
    answer: sandboxAnswerSchema,
  }),
  unsupportedSchema,
  failedSchema,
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
