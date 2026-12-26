import { Schema as EffectSchema } from "effect";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const workspaceGithubRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
});

export const workspaceGithubMoveRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  sourceWorkspaceId: workspaceIdSchema,
});

export const workspaceGithubMoveAnswerSchema = workspaceGithubRequestSchema;

export const workspaceGithubConnectAnswerSchema = EffectSchema.Struct({
  url: EffectSchema.String.check(EffectSchema.isNonEmpty()),
});
