import { optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { SANDBOX_VCPU_SIZES } from "./sandbox-size.js";
import { countedNumber } from "./service-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const WORKSPACE_SANDBOX_SIZE_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

const sandboxVcpusSchema = EffectSchema.Literals(SANDBOX_VCPU_SIZES);

export const workspaceSandboxSizeAnswerSchema = EffectSchema.Struct({
  vcpus: countedNumber,
  sizable: optionalReadingUnknown(EffectSchema.Boolean),
});

export type WorkspaceSandboxSizeAnswer = typeof workspaceSandboxSizeAnswerSchema.Type;

export function sandboxSizable(answer: WorkspaceSandboxSizeAnswer): boolean {
  return answer.sizable !== false;
}

export const workspaceSandboxSizePutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  vcpus: sandboxVcpusSchema,
});
