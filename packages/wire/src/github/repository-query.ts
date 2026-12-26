import { Schema as EffectSchema, SchemaTransformation } from "effect";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { workspaceIdSchema } from "../tasks/task-wire.js";
import {
  GITHUB_REPOSITORIES_QUERY,
  githubPullRequestNumberSchema,
} from "./github-repositories-wire.js";

export const repositoryPlaceQuery = {
  [GITHUB_REPOSITORIES_QUERY.WORKSPACE_ID]: workspaceIdSchema,
  [GITHUB_REPOSITORIES_QUERY.REPOSITORY]: githubRepositoryFullNameSchema,
};

const numberQuerySchema = EffectSchema.String.pipe(
  EffectSchema.decodeTo(
    githubPullRequestNumberSchema,
    SchemaTransformation.transform({
      decode: (text): number => Number(text),
      encode: (number): string => String(number),
    }),
  ),
);

export const numberedQuerySchema = EffectSchema.Struct({
  ...repositoryPlaceQuery,
  [GITHUB_REPOSITORIES_QUERY.NUMBER]: numberQuerySchema,
});
