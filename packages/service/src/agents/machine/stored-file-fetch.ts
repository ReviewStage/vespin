import { randomUUID } from "node:crypto";
import type { StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import { DEVICE_AGENT_BOUNDS } from "@repo/features/device-agent-wire";
import type { CommandAsk, CommandRun, SandboxFile } from "@repo/sandbox";
import { Effect } from "effect";
import {
  BLOB_STORE_FAILURE,
  BlobStore,
  type BlobStoreFailure,
  logBlobStoreFailure,
} from "../../storage/blob-store.js";
import { assertConfigSafe } from "./sandbox-upload.js";

const FILE_FETCH_SECONDS = DEVICE_AGENT_BOUNDS.FETCH_WAIT_MS / 1_000;

const FETCH_URL_SECONDS = 15 * 60;

const FETCH_URL_VARIABLE = "VESPIN_FETCH_URL";

const FETCH_SCRIPT_NAME = "fetch-file";

const STAGED_FETCH_PREFIX = "sandbox-fetches";

const STAGED_CONTENT_TYPE = "application/octet-stream";

const FETCH_SCRIPT = [
  "set -o pipefail",
  'folder="$(dirname -- "$1")"',
  'mkdir -p -- "$folder" || exit 1',
  '[ "$(realpath -e -- "$folder")" = "$(realpath -e -- "$4")${folder#"$4"}" ] || exit 1',
  'staged="$(mktemp -- "$folder/.vespin-fetch.XXXXXX")" || exit 1',
  `printf 'url = "%s"\\n' "$${FETCH_URL_VARIABLE}" | timeout ${FILE_FETCH_SECONDS + 5} curl -sS --fail --max-time ${FILE_FETCH_SECONDS} --max-filesize "$3" -o "$staged" -K - || { rm -f -- "$staged"; exit 1; }`,
  '[ "$(stat -c %s -- "$staged")" = "$3" ] || { rm -f -- "$staged"; exit 1; }',
  'chmod "$2" -- "$staged" && mv -fT -- "$staged" "$1" || { rm -f -- "$staged"; exit 1; }',
].join("\n");

export interface FileFetch {
  readonly path: string;
  readonly mode: number;
  readonly byteCount: number;
  readonly url: string;
}

export function fileFetches(
  files: readonly StoredRunnerLineFile[],
): Effect.Effect<readonly FileFetch[], BlobStoreFailure> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;

    return yield* Effect.forEach(files, (file) =>
      Effect.map(
        store.presignGet(file.blobKey, { validForSeconds: FETCH_URL_SECONDS }),
        (url): FileFetch => ({ path: file.path, mode: file.mode, byteCount: file.byteCount, url }),
      ),
    );
  });
}

export function fetchFileAsk(fetch: FileFetch, root: string): CommandAsk | undefined {
  assertConfigSafe(fetch.url);

  if (!fetch.path.startsWith(`${root}/`)) return undefined;

  return {
    command: "bash",
    args: [
      "-c",
      FETCH_SCRIPT,
      FETCH_SCRIPT_NAME,
      fetch.path,
      fetch.mode.toString(8),
      fetch.byteCount.toString(),
      root,
    ],
    env: { [FETCH_URL_VARIABLE]: fetch.url },
  };
}

export function fileFetched(run: Pick<CommandRun, "exitCode">): boolean {
  return run.exitCode === 0;
}

function fetchMissed(fetch: FileFetch): Effect.Effect<readonly string[]> {
  return Effect.as(
    Effect.logWarning(`an attached file was not fetched onto its machine: ${fetch.path}`),
    [fetch.path],
  );
}

export function isBlobStoreUnconfigured(failure: BlobStoreFailure): boolean {
  return failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED;
}

export function withStagedFiles<A, E, R, R2 = never>(
  files: readonly SandboxFile[],
  use: (staged: readonly StoredRunnerLineFile[]) => Effect.Effect<A, E, R>,
  onStaged?: (keys: readonly string[], ttlSeconds: number) => Effect.Effect<void, never, R2>,
): Effect.Effect<A, E | BlobStoreFailure, R | R2> {
  if (files.length === 0) return use([]);

  return Effect.scoped(
    Effect.gen(function* () {
      const store = yield* BlobStore;
      const keys: string[] = [];
      let tombstoned = false;

      const ensureTombstoned = () =>
        tombstoned || keys.length === 0 || onStaged === undefined
          ? Effect.void
          : Effect.andThen(
              Effect.sync(() => {
                tombstoned = true;
              }),
              onStaged(keys, FETCH_URL_SECONDS),
            );

      yield* Effect.addFinalizer(() =>
        keys.length === 0
          ? Effect.void
          : store.delete(keys).pipe(
              Effect.tapError((failure) =>
                Effect.andThen(logBlobStoreFailure(failure), ensureTombstoned()),
              ),
              Effect.ignore,
            ),
      );

      const staged = yield* Effect.forEach(
        files,
        (file) =>
          Effect.gen(function* () {
            const blobKey = `${STAGED_FETCH_PREFIX}/${randomUUID()}`;
            yield* store.put(blobKey, file.contents, STAGED_CONTENT_TYPE);
            keys.push(blobKey);

            return {
              path: file.path,
              mode: file.mode,
              blobKey,
              byteCount: file.contents.byteLength,
            } satisfies StoredRunnerLineFile;
          }),
        { concurrency: "unbounded" },
      );

      yield* ensureTombstoned();

      return yield* use(staged);
    }),
  );
}

export function fetchesMissed<E>(
  fetches: readonly FileFetch[],
  fetchedOne: (fetch: FileFetch) => Effect.Effect<boolean, E>,
): Effect.Effect<readonly string[], E> {
  return Effect.map(
    Effect.forEach(
      fetches,
      (fetch) =>
        Effect.flatMap(fetchedOne(fetch), (fetched) =>
          fetched ? Effect.succeed([]) : fetchMissed(fetch),
        ),
      { concurrency: "unbounded" },
    ),
    (missed) => missed.flat(),
  );
}
