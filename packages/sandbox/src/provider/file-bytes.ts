import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { createGzip } from "node:zlib";
import type { CommandResult, ProviderInstance } from "computesdk";
import { pack } from "tar-stream";
import type { SandboxFileBytes } from "../compute-sandbox.js";
import type { SandboxFile } from "../vocabulary.js";

const UPLOAD_TEMP_PREFIX = "/tmp/.vespin-files-";

const ARCHIVE_FILENAME = "archive.tgz.b64";

const SHARED_UMASK = "0022";

const COMMAND_TIMEOUT_MS = 180_000;

const READ_CHUNK_BYTES = 512 * 1024;

const MISSING_FILE_PATTERN = /no such file/iu;

const FILE_SIZE_PATTERN = /^\d+$/u;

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
  const gzip = createGzip();
  const chunks: Buffer[] = [];

  const collected = new Promise<Buffer>((resolve, reject) => {
    archive.on("error", reject);
    gzip.on("error", reject);
    gzip.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    gzip.on("end", () => resolve(Buffer.concat(chunks)));
  });

  archive.pipe(gzip);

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

  return collected;
}

async function cleanupStaging(
  instance: ProviderInstance,
  tempDir: string,
  tempPath: string,
): Promise<void> {
  await instance.filesystem.remove(tempPath).catch(() => undefined);
  await instance.filesystem.remove(tempDir).catch(() => undefined);
}

async function extractBatch(
  instance: ProviderInstance,
  entries: readonly TarFileEntry[],
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const encoded = (await packTarGz(entries)).toString("base64");
  const tempDir = `${UPLOAD_TEMP_PREFIX}${randomUUID()}`;
  const tempPath = `${tempDir}/${ARCHIVE_FILENAME}`;
  const quotedTempDir = shellWord(tempDir);
  const quotedTempPath = shellWord(tempPath);
  const quotedDir = shellWord(directory);

  try {
    signal.throwIfAborted();

    const prepared = await instance.runCommand(`mkdir -m 0700 -- ${quotedTempDir}`, {
      timeout: COMMAND_TIMEOUT_MS,
    });

    if (prepared.exitCode !== 0) {
      const detail = prepared.stderr.trim();

      throw new Error(
        detail === ""
          ? `failed to prepare upload directory (exit ${prepared.exitCode})`
          : `failed to prepare upload directory (exit ${prepared.exitCode}): ${detail}`,
      );
    }

    signal.throwIfAborted();
    await instance.filesystem.writeFile(tempPath, encoded);

    signal.throwIfAborted();

    const result = await instance.runCommand(
      `d=${quotedTempDir}; f=${quotedTempPath}; trap 'rm -rf -- "$d"' EXIT; umask ${SHARED_UMASK}; base64 -d "$f" | tar -xzpof - -C ${quotedDir}`,
      { timeout: COMMAND_TIMEOUT_MS },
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
    await cleanupStaging(instance, tempDir, tempPath);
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

function byteLimit(maxBytes: number): number {
  if (maxBytes === Number.POSITIVE_INFINITY) return maxBytes;

  return Number.isFinite(maxBytes) ? Math.max(0, Math.floor(maxBytes)) : 0;
}

function firstChunkScript(path: string, maxBytes: number): string {
  return [
    "LC_ALL=C",
    "export LC_ALL",
    `p=${shellWord(path)}`,
    'if [ -d "$p" ]; then printf "is a directory: %s\\n" "$p" >&2; exit 1; fi',
    'size=$(wc -c < "$p") || exit 1',
    "size=$(($size))",
    `count=${maxBytes}`,
    'if [ "$size" -lt "$count" ]; then count=$size; fi',
    'printf "%s\\n" "$size"',
    'if [ "$count" -gt 0 ]; then head -c "$count" < "$p" | base64; fi',
  ].join("\n");
}

function laterChunkScript(path: string, offset: number, byteCount: number): string {
  return `tail -c +${offset + 1} < ${shellWord(path)} | head -c ${byteCount} | base64`;
}

function readFailure(result: CommandResult): Error {
  const detail = result.stderr.trim();

  return new Error(
    detail === ""
      ? `failed to read file (exit ${result.exitCode})`
      : `failed to read file (exit ${result.exitCode}): ${detail}`,
  );
}

function decodedChunk(encoded: string, expectedBytes: number): Buffer {
  const chunk = Buffer.from(encoded, "base64");

  if (chunk.byteLength !== expectedBytes) {
    throw new Error(
      `failed to read file: got ${chunk.byteLength} of the ${expectedBytes} bytes asked for`,
    );
  }

  return chunk;
}

async function readComputeFile(
  instance: ProviderInstance,
  path: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array | undefined> {
  signal.throwIfAborted();
  const limit = byteLimit(maxBytes);

  const first = await instance.runCommand(
    firstChunkScript(path, Math.min(READ_CHUNK_BYTES, limit)),
    { timeout: COMMAND_TIMEOUT_MS },
  );

  if (first.exitCode !== 0) {
    if (MISSING_FILE_PATTERN.test(first.stderr)) return undefined;

    throw readFailure(first);
  }

  const sizeEnd = first.stdout.indexOf("\n");
  const size = first.stdout.slice(0, Math.max(0, sizeEnd));

  if (!FILE_SIZE_PATTERN.test(size)) throw new Error("failed to read file: its size is missing");

  const expected = Math.min(Number(size), limit);

  const chunks = [
    decodedChunk(first.stdout.slice(sizeEnd + 1), Math.min(READ_CHUNK_BYTES, expected)),
  ];

  for (let offset = READ_CHUNK_BYTES; offset < expected; offset += READ_CHUNK_BYTES) {
    signal.throwIfAborted();
    const byteCount = Math.min(READ_CHUNK_BYTES, expected - offset);

    const next = await instance.runCommand(laterChunkScript(path, offset, byteCount), {
      timeout: COMMAND_TIMEOUT_MS,
    });

    if (next.exitCode !== 0) throw readFailure(next);

    chunks.push(decodedChunk(next.stdout, byteCount));
  }

  return new Uint8Array(Buffer.concat(chunks, expected));
}

export const COMPUTE_FILE_BYTES: SandboxFileBytes = {
  write: writeComputeFiles,
  read: readComputeFile,
};
