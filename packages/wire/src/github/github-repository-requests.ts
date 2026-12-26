import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";

export const workspaceTokenRepositoryRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  added: EffectSchema.Boolean,
});

export const TOKEN_REPOSITORIES_MAX = 500;

const APP_REPOSITORIES_MAX = 5_000;

function repositoryNamesSchema(max: number) {
  return EffectSchema.Array(githubRepositoryFullNameSchema).check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(max),
  );
}

const tokenRepositoryNamesSchema = repositoryNamesSchema(TOKEN_REPOSITORIES_MAX);

const appRepositoryNamesSchema = repositoryNamesSchema(APP_REPOSITORIES_MAX);

export const workspaceTokenRepositoriesRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repositories: tokenRepositoryNamesSchema,
  added: EffectSchema.Boolean,
  alsoRemoved: EffectSchema.optionalKey(tokenRepositoryNamesSchema),
});

export type WorkspaceTokenRepositoriesRequest = typeof workspaceTokenRepositoriesRequestSchema.Type;

export const workspaceAppRepositoryRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  checked: EffectSchema.Boolean,
});

export const workspaceAppRepositoriesRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repositories: appRepositoryNamesSchema,
  checked: EffectSchema.Boolean,
  alsoUnchecked: EffectSchema.optionalKey(appRepositoryNamesSchema),
});

export type WorkspaceAppRepositoriesRequest = typeof workspaceAppRepositoriesRequestSchema.Type;
