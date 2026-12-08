import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { zstdCompressSync } from "node:zlib";
import { hostRunnerUnitFiles, LINUX_ARCH, type LinuxArch } from "@repo/agent-runner/pins";
import { SANDBOX_REQUEST_BOUNDS } from "../src/sandbox-request-wire.js";

const RUNNER_DIST = join(
  dirname(fileURLToPath(import.meta.resolve("@repo/agent-runner/pins"))),
  "..",
  "dist",
);

async function compressedBytes(arch: LinuxArch): Promise<number> {
  const sizes = await Promise.all(
    hostRunnerUnitFiles(arch).map(
      async (name) => zstdCompressSync(await readFile(join(RUNNER_DIST, name))).length,
    ),
  );

  return sizes.reduce((total, size) => total + size, 0);
}

async function main(): Promise<void> {
  const over: string[] = [];

  for (const arch of Object.values(LINUX_ARCH)) {
    const bytes = await compressedBytes(arch);
    process.stdout.write(
      `the ${arch} runner is ${bytes} bytes in zstd, of ${SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES}\n`,
    );

    if (bytes > SANDBOX_REQUEST_BOUNDS.MAX_FILES_BYTES) over.push(arch);
  }

  if (over.length > 0) {
    process.stderr.write(
      `the ${over.join(" and ")} runner no longer fits one write_files request in zstd\n`,
    );
    process.exitCode = 1;
  }
}

await main();
