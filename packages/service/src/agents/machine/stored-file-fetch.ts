import type { StoredRunnerLineFile } from "@repo/database/schemas/runner-line";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { Effect } from "effect";
import { BlobStore, type BlobStoreFailure } from "../../storage/blob-store.js";
import { assertConfigSafe } from "./sandbox-upload.js";

export const FILE_FETCH_SECONDS = 300;

const FETCH_URL_SECONDS = 15 * 60;

const FETCH_URL_VARIABLE = "VESPIN_FETCH_URL";

const FETCH_SCRIPT_NAME = "fetch-file";

const FETCH_SCRIPT = [
  "set -o pipefail",
  'mkdir -p -- "$(dirname -- "$1")"',
  `printf 'url = "%s"\\n' "$${FETCH_URL_VARIABLE}" | timeout ${FILE_FETCH_SECONDS + 5} curl -sS --fail --max-time ${FILE_FETCH_SECONDS} -o "$1" -K -`,
  'chmod "$2" -- "$1"',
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

export function fetchFileAsk(fetch: FileFetch): CommandAsk {
  assertConfigSafe(fetch.url);

  return {
    command: "bash",
    args: ["-c", FETCH_SCRIPT, FETCH_SCRIPT_NAME, fetch.path, fetch.mode.toString(8)],
    env: { [FETCH_URL_VARIABLE]: fetch.url },
  };
}

export function fileFetched(run: Pick<CommandRun, "exitCode">): boolean {
  return run.exitCode === 0;
}

export function fetchMissed(fetch: FileFetch): Effect.Effect<void> {
  return Effect.logWarning(`an attached file was not fetched onto its machine: ${fetch.path}`);
}
