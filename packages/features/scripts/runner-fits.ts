import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { zstdCompressSync } from "node:zlib";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import { SANDBOX_REQUEST_BOUNDS } from "../src/sandbox-request-wire.js";

const RUNNER_DIST = join(
  dirname(fileURLToPath(import.meta.resolve("@repo/agent-runner/pins"))),
  "..",
  "dist",
);

async function compressedBytes(): Promise<number> {
  const sizes = await Promise.all(
    Object.values(RUNNER_UNIT).map(
      async (name) => zstdCompressSync(await readFile(join(RUNNER_DIST, name))).length,
    ),
  );

  return sizes.reduce((total, size) => total + size, 0);
}

async function main(): Promise<void> {
  const bytes = await compressedBytes();
  process.stdout.write(
    `the runner is ${bytes} bytes in zstd, of ${SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES}\n`,
  );

  if (bytes > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES) {
    process.stderr.write("the runner no longer fits one write_files request in zstd\n");
    process.exitCode = 1;
  }
}

await main();
