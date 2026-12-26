import { Schema as EffectSchema } from "effect";
import { workspaceIdSchema } from "../tasks/task-wire.js";

const MAX_ORGANIZATION_ID_CHARS = 64;

const organizationIdSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MAX_ORGANIZATION_ID_CHARS),
);

export const WORKSPACE_LINEAR_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const workspaceLinearRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const workspaceLinearInstallAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});

export const workspaceLinearDisconnectRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  organizationId: organizationIdSchema,
});

const workspaceLinearOrganizationSchema = EffectSchema.Struct({
  organizationId: organizationIdSchema,
  name: EffectSchema.optionalKey(EffectSchema.String),
});

export type WorkspaceLinearOrganization = typeof workspaceLinearOrganizationSchema.Type;

export const workspaceLinearAnswerSchema = EffectSchema.Struct({
  configured: EffectSchema.Boolean,
  organizations: EffectSchema.Array(workspaceLinearOrganizationSchema),
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type WorkspaceLinear = typeof workspaceLinearAnswerSchema.Type;
