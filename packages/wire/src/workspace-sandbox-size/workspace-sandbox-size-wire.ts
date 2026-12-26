import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { optionalReadingUnknown } from "../lenient-read.js";
import { SANDBOX_VCPU_SIZES } from "../sandbox-provider.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const WORKSPACE_SANDBOX_SIZE_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

const sandboxVcpusSchema = EffectSchema.Literals(SANDBOX_VCPU_SIZES);

export const workspaceSandboxSizeAnswerSchema = EffectSchema.Struct({
  vcpus: countedNumber,
  sizable: optionalReadingUnknown(EffectSchema.Boolean),
});

export type WorkspaceSandboxSizeAnswer = typeof workspaceSandboxSizeAnswerSchema.Type;

export const workspaceSandboxSizePutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  vcpus: sandboxVcpusSchema,
});
