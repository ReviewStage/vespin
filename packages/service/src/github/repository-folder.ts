import type { GitHubFailure } from "@repo/github";
import { HTTP_STATUS, repositoryParts } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { type GitHubBearer, githubRead, readOptional } from "./github-app.js";
import { repositorySegments } from "./repository-file.js";

export const GIT_ENTRY = {
  BLOB: "blob",
  TREE: "tree",
  COMMIT: "commit",
} as const;

const LINK_MODE = "120000";

type GitEntry = (typeof GIT_ENTRY)[keyof typeof GIT_ENTRY];

const TreeSchema = Schema.Struct({
  sha: Schema.optionalKey(Schema.String),
  tree: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      type: Schema.Literals(Object.values(GIT_ENTRY)),
      mode: Schema.optionalKey(Schema.String),
      size: Schema.optionalKey(Schema.Number),
    }),
  ),
  truncated: Schema.Boolean,
});

interface RepositoryEntry {
  readonly name: string;
  readonly type: GitEntry;
  readonly link?: true;
  readonly size?: number;
}

export type RepositoryFolder =
  | { readonly found: false }
  | {
      readonly found: true;
      readonly entries: readonly RepositoryEntry[];
      readonly truncated: boolean;
      readonly sha?: string;
    };

const NO_FOLDER: RepositoryFolder = { found: false };

const NO_COMMITS: RepositoryFolder = { found: true, entries: [], truncated: false };

const UNPROCESSABLE = 422;

function folderOf(answer: typeof TreeSchema.Type): RepositoryFolder {
  return {
    found: true,
    entries: answer.tree.map((entry) => ({
      name: entry.path,
      type: entry.type,
      ...(entry.mode === LINK_MODE ? { link: true as const } : undefined),
      ...(entry.size === undefined ? undefined : { size: entry.size }),
    })),
    truncated: answer.truncated,
    ...(answer.sha === undefined ? undefined : { sha: answer.sha }),
  };
}

export function readRepositoryFolder(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  path: string,
  recursive = false,
): Effect.Effect<RepositoryFolder, GitHubFailure> {
  return Effect.gen(function* () {
    if (path !== "" && repositorySegments(path) === undefined) return NO_FOLDER;

    return yield* readOptional(
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", {
          ...repositoryParts(repository.fullName),
          tree_sha: `${ref}:${path}`,
          ...(recursive && { recursive: "1" }),
        }),
        TreeSchema,
      ),
    ).pipe(
      Effect.map((read) => (Option.isNone(read) ? NO_FOLDER : folderOf(read.value))),
      Effect.catchTag("GitHubRejected", (rejected) => {
        if (rejected.status === UNPROCESSABLE) return Effect.succeed(NO_FOLDER);

        if (rejected.status === HTTP_STATUS.CONFLICT) {
          return Effect.succeed(path === "" ? NO_COMMITS : NO_FOLDER);
        }

        return Effect.fail(rejected);
      }),
    );
  });
}
