import type { GitHubFailure } from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Result, Schema } from "effect";
import { Base64 } from "effect/encoding";
import { type GitHubBearer, githubRead, readOptional } from "./github-app.js";

const FileContentsSchema = Schema.Struct({
  type: Schema.Literal("file"),
  size: Schema.Number,
  encoding: Schema.String,
  content: Schema.String,
});

const OtherContentsSchema = Schema.Union([
  Schema.Struct({ type: Schema.String }),
  Schema.Array(Schema.Unknown),
]);

const ContentsSchema = Schema.Union([FileContentsSchema, OtherContentsSchema]);

const BASE64 = "base64";

export type RepositoryFile =
  | { readonly regular: false; readonly notFound: boolean }
  | { readonly regular: true; readonly bytes: number; readonly content: Uint8Array | undefined };

const NOT_FOUND: RepositoryFile = { regular: false, notFound: true };

const NOT_REGULAR: RepositoryFile = { regular: false, notFound: false };

export function repositorySegments(path: string): readonly string[] | undefined {
  const segments = path.split("/");

  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return undefined;
  }

  return segments;
}

export function readRepositoryFile(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  path: string,
): Effect.Effect<RepositoryFile, GitHubFailure> {
  return Effect.gen(function* () {
    if (repositorySegments(path) === undefined) return NOT_REGULAR;

    const read = yield* readOptional(
      githubRead(
        bearer.client.request("GET /repos/{owner}/{repo}/contents/{path}", {
          ...repositoryParts(repository.fullName),
          path,
          ref,
        }),
        ContentsSchema,
      ),
    );

    if (Option.isNone(read)) return NOT_FOUND;
    const answer = read.value;

    if (!Schema.is(FileContentsSchema)(answer)) return NOT_REGULAR;

    const decoded =
      answer.encoding === BASE64
        ? Result.getOrUndefined(Base64.decode(answer.content.replace(/\s/gu, "")))
        : undefined;

    return { regular: true, bytes: answer.size, content: decoded } satisfies RepositoryFile;
  });
}

const BranchRefSchema = Schema.Struct({
  object: Schema.Struct({ type: Schema.Literal("commit"), sha: Schema.String }),
});

export function readBranchHead(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  branch: string,
): Effect.Effect<string | undefined, GitHubFailure> {
  const read = githubRead(
    bearer.client.request("GET /repos/{owner}/{repo}/git/ref/{ref}", {
      ...repositoryParts(repository.fullName),
      ref: `heads/${branch}`,
    }),
    BranchRefSchema,
  );

  return Effect.map(readOptional(read), (answer) =>
    Option.getOrUndefined(Option.map(answer, (each) => each.object.sha)),
  );
}
