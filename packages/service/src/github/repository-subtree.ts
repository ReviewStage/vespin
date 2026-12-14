import type { GitHubFailure } from "@repo/github";
import { Effect, Option } from "effect";
import type { GitHubBearer } from "./github-app.js";
import { ARCHIVE_PICK, type ArchivePick, type RepositoryArchive } from "./repository-archive.js";
import { readBranchHead, readRepositoryFile } from "./repository-file.js";
import { GIT_ENTRY, readRepositoryFolder } from "./repository-folder.js";

const SUBTREE_BOUNDS = {
  MAX_READ_FILES: 50,
  MAX_KEPT_BYTES: 16 * 1024 * 1024,
  READS_AT_ONCE: 8,
} as const;

const COMMIT_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;

const UNREAD = Option.none<RepositoryArchive>();

interface SubtreeFile {
  readonly path: string;
  readonly size: number;
  readonly pick: ArchivePick;
}

function commitOf(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
): Effect.Effect<string | undefined, GitHubFailure> {
  return COMMIT_SHA.test(ref) ? Effect.succeed(ref) : readBranchHead(bearer, repository, ref);
}

export function readRepositorySubtree(
  bearer: GitHubBearer,
  repository: { readonly fullName: string },
  ref: string,
  folder: string,
  pick: (path: string) => ArchivePick,
): Effect.Effect<Option.Option<RepositoryArchive>, GitHubFailure> {
  return Effect.gen(function* () {
    const sha = yield* commitOf(bearer, repository, ref);

    if (sha === undefined) return UNREAD;
    const tree = yield* readRepositoryFolder(bearer, repository, sha, folder, true);

    if (!tree.found || tree.truncated) return UNREAD;

    const listed = tree.entries.flatMap((entry): SubtreeFile[] => {
      if (entry.type !== GIT_ENTRY.BLOB || entry.link === true || entry.size === undefined) {
        return [];
      }

      const path = `${folder}/${entry.name}`;

      return [{ path, size: entry.size, pick: pick(path) }];
    });

    const kept = listed.filter((file) => file.pick === ARCHIVE_PICK.BYTES);

    if (
      kept.length > SUBTREE_BOUNDS.MAX_READ_FILES ||
      kept.reduce((total, file) => total + file.size, 0) > SUBTREE_BOUNDS.MAX_KEPT_BYTES
    ) {
      return UNREAD;
    }

    const read = yield* Effect.forEach(
      kept,
      (file) => readRepositoryFile(bearer, repository, sha, file.path),
      { concurrency: SUBTREE_BOUNDS.READS_AT_ONCE },
    );

    const bytes = new Map<string, Uint8Array>();

    for (const [at, file] of kept.entries()) {
      const one = read[at];

      if (one?.regular !== true || one.content === undefined) return UNREAD;
      bytes.set(file.path, one.content);
    }

    const files = new Map(
      listed.flatMap((file) => {
        if (file.pick === ARCHIVE_PICK.SKIP) return [];
        const content = bytes.get(file.path);

        return [
          [
            file.path,
            content === undefined ? { size: file.size } : { size: file.size, bytes: content },
          ],
        ] as const;
      }),
    );

    return Option.some({ sha, files });
  });
}
