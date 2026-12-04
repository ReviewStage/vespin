import { Schema as EffectSchema } from "effect";
import { SANDBOX_VCPU_SIZES } from "./sandbox-size.js";
import { countedNumber } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const WORKSPACE_SANDBOX_SIZE_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const sandboxVcpusSchema = EffectSchema.Literals(SANDBOX_VCPU_SIZES);

export const workspaceSandboxSizeAnswerSchema = EffectSchema.Struct({
  vcpus: countedNumber,
});

export type WorkspaceSandboxSizeAnswer = typeof workspaceSandboxSizeAnswerSchema.Type;

export const workspaceSandboxSizePutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  vcpus: sandboxVcpusSchema,
});
