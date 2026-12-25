import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { memberRefSchema } from "../member-ref.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const WORKSPACE_ENVIRONMENT_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const WORKSPACE_ENVIRONMENT_BOUNDS = {
  MAX_NAME_CHARS: 256,
  MAX_VALUE_CHARS: 32 * 1024,
  MAX_SAVED: 100,
} as const;

export const workspaceVariableNameSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(WORKSPACE_ENVIRONMENT_BOUNDS.MAX_NAME_CHARS),
  EffectSchema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u),
);

const workspaceVariableValueSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(WORKSPACE_ENVIRONMENT_BOUNDS.MAX_VALUE_CHARS),
);

const workspaceVariableSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  updatedAt: countedNumber,
  secret: EffectSchema.optionalKey(EffectSchema.Boolean),
  value: EffectSchema.optionalKey(EffectSchema.String),
  createdAt: EffectSchema.optionalKey(countedNumber),
  createdBy: EffectSchema.optionalKey(memberRefSchema),
  updatedBy: EffectSchema.optionalKey(memberRefSchema),
});

export type WorkspaceVariable = typeof workspaceVariableSchema.Type;

export const workspaceEnvironmentAnswerSchema = EffectSchema.Struct({
  variables: EffectSchema.Array(workspaceVariableSchema),
});

export type WorkspaceEnvironmentAnswer = typeof workspaceEnvironmentAnswerSchema.Type;

export const workspaceVariablePutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  name: workspaceVariableNameSchema,
  value: workspaceVariableValueSchema,
});

const workspaceVariableSavedSchema = EffectSchema.Struct({
  name: workspaceVariableNameSchema,
  value: workspaceVariableValueSchema,
});

export const savedVariablesSchema = EffectSchema.Array(workspaceVariableSavedSchema).check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(WORKSPACE_ENVIRONMENT_BOUNDS.MAX_SAVED),
  EffectSchema.makeFilter(
    (variables: readonly { readonly name: string }[]) =>
      new Set(variables.map((each) => each.name)).size === variables.length,
  ),
);

export const workspaceVariablesSaveRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  secret: EffectSchema.Boolean,
  variables: savedVariablesSchema,
});

export type WorkspaceVariablesSaveRequest = typeof workspaceVariablesSaveRequestSchema.Type;

export const workspaceVariableDeleteRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  name: workspaceVariableNameSchema,
});
