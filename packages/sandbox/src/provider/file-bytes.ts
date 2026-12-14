import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { gzipSync } from "node:zlib";
import type { ProviderInstance } from "computesdk";
import { pack } from "tar-stream";
import type { SandboxFileBytes } from "../compute-sandbox.js";
import type { SandboxFile } from "../vocabulary.js";

const MISSING_EXIT = 44;

const UPLOAD_TEMP_PREFIX = "/tmp/.vespin-files-";

const UPLOAD_TEMP_SUFFIX = ".tgz.b64";

const SHARED_UMASK = "0022";

interface TarFileEntry {
  readonly name: string;
  readonly contents: Uint8Array;
  readonly mode: number;
}

function shellWord(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

function normalizedPath(path: string): string {
  return posix.normalize(path);
}

function lastOfEachPath(files: readonly SandboxFile[]): readonly SandboxFile[] {
  return [...new Map(files.map((file) => [normalizedPath(file.path), file])).values()];
}

function stripLeadingSlashes(path: string): string {
  let start = 0;

  while (start < path.length && path[start] === "/") start += 1;

  return path.slice(start);
}

async function packTarGz(entries: readonly TarFileEntry[]): Promise<Buffer> {
  const archive = pack();
  const chunks: Buffer[] = [];

  const collected = new Promise<Buffer>((resolve, reject) => {
    archive.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    archive.on("end", () => resolve(Buffer.concat(chunks)));
    archive.on("error", reject);
  });

  for (const entry of entries) {
    const buffer = Buffer.from(
      entry.contents.buffer,
      entry.contents.byteOffset,
      entry.contents.byteLength,
    );

    await new Promise<void>((resolve, reject) => {
      archive.entry(
        {
          name: entry.name,
          type: "file",
          mode: entry.mode,
          size: buffer.byteLength,
        },
        buffer,
        (cause) => {
          if (cause) reject(cause);
          else resolve();
        },
      );
    });
  }

  archive.finalize();

  return gzipSync(await collected);
}

async function extractBatch(
  instance: ProviderInstance,
  entries: readonly TarFileEntry[],
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const encoded = (await packTarGz(entries)).toString("base64");
  const tempPath = `${UPLOAD_TEMP_PREFIX}${randomUUID()}${UPLOAD_TEMP_SUFFIX}`;

  signal.throwIfAborted();
  await instance.filesystem.writeFile(tempPath, encoded);

  try {
    signal.throwIfAborted();
    const quotedTemp = shellWord(tempPath);
    const quotedDir = shellWord(directory);

    const result = await instance.runCommand(
      `f=${quotedTemp}; trap 'rm -f -- "$f"' EXIT; umask ${SHARED_UMASK}; base64 -d "$f" | tar -xzpof - -C ${quotedDir}`,
    );

    if (result.exitCode !== 0) {
      const detail = result.stderr.trim();

      throw new Error(
        detail === ""
          ? `failed to extract files (exit ${result.exitCode})`
          : `failed to extract files (exit ${result.exitCode}): ${detail}`,
      );
    }
  } catch (cause) {
    await instance.filesystem.remove(tempPath).catch(() => undefined);
    throw cause;
  }
}

async function writeComputeFiles(
  instance: ProviderInstance,
  files: readonly SandboxFile[],
  signal: AbortSignal,
): Promise<void> {
  const unique = lastOfEachPath(files);

  if (unique.length === 0) return;

  const absolute: TarFileEntry[] = [];
  const relative: TarFileEntry[] = [];

  for (const file of unique) {
    const path = normalizedPath(file.path);

    if (path.startsWith("/")) {
      const name = stripLeadingSlashes(path);

      if (name === "") throw new Error(`cannot write file at root path: ${file.path}`);

      absolute.push({ name, contents: file.contents, mode: file.mode });
    } else {
      relative.push({ name: path, contents: file.contents, mode: file.mode });
    }
  }

  if (absolute.length > 0) await extractBatch(instance, absolute, "/", signal);

  if (relative.length > 0) await extractBatch(instance, relative, ".", signal);
}

async function readComputeFile(
  instance: ProviderInstance,
  path: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array | undefined> {
  signal.throwIfAborted();
  const limit = Math.max(0, Math.floor(maxBytes));
  const quotedPath = shellWord(path);

  const script = [
    `p=${quotedPath}`,
    `if [ ! -e "$p" ]; then exit ${MISSING_EXIT}; fi`,
    'if [ -d "$p" ]; then printf "is a directory: %s\\n" "$p" >&2; exit 1; fi',
    'if [ ! -r "$p" ]; then printf "permission denied: %s\\n" "$p" >&2; exit 1; fi',
    "exec 3>&1",
    `s=$( { { head -c ${limit} -- "$p"; printf '%s' $? >&4; } | base64 >&3; } 4>&1 )`,
    'exit "$s"',
  ].join("\n");

  const result = await instance.runCommand(script);

  if (result.exitCode === MISSING_EXIT) return undefined;

  if (result.exitCode !== 0) {
    const detail = result.stderr.trim();

    throw new Error(
      detail === ""
        ? `failed to read file (exit ${result.exitCode})`
        : `failed to read file (exit ${result.exitCode}): ${detail}`,
    );
  }

  return new Uint8Array(Buffer.from(result.stdout, "base64"));
}

export const COMPUTE_FILE_BYTES: SandboxFileBytes = {
  write: writeComputeFiles,
  read: readComputeFile,
};
