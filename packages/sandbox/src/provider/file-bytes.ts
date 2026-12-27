import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { createGzip } from "node:zlib";
import type { CommandResult, ProviderInstance } from "computesdk";
import { pack } from "tar-stream";
import type { SandboxFileBytes } from "../compute-sandbox.js";
import { SANDBOX_TEMP } from "../sandbox-temp.js";
import type { SandboxFile } from "../vocabulary.js";

const UPLOAD_TEMP_PREFIX = `${SANDBOX_TEMP.FOLDER}/${SANDBOX_TEMP.UPLOAD_PREFIX}`;

const ARCHIVE_SUFFIX = ".tgz.b64";

const ARCHIVE_MODE = 0o600;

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

interface StagedArchive {
  readonly path: string;
  readonly landing: string;
}

async function archiveStaged(
  instance: ProviderInstance,
  entries: readonly TarFileEntry[],
  directory: string,
  signal: AbortSignal,
): Promise<StagedArchive> {
  signal.throwIfAborted();
  const encoded = (await packTarGz(entries)).toString("base64");
  const path = `${UPLOAD_TEMP_PREFIX}${randomUUID()}${ARCHIVE_SUFFIX}`;

  try {
    signal.throwIfAborted();
    await instance.filesystem.writeFile(path, encoded, { mode: ARCHIVE_MODE });
    signal.throwIfAborted();
  } catch (cause) {
    await instance.filesystem.remove(path).catch(() => undefined);
    throw cause;
  }

  return {
    path,
    landing: `f=${shellWord(path)}; trap 'rm -f -- "$f"' EXIT; umask ${SHARED_UMASK}; base64 -d "$f" | tar -xzpof - -C ${shellWord(directory)}`,
  };
}

async function extractBatch(
  instance: ProviderInstance,
  entries: readonly TarFileEntry[],
  directory: string,
  signal: AbortSignal,
): Promise<void> {
  const { path, landing } = await archiveStaged(instance, entries, directory, signal);

  try {
    const result = await instance.runCommand(landing, { timeout: COMMAND_TIMEOUT_MS });

    if (result.exitCode !== 0) {
      const detail = result.stderr.trim();

      throw new Error(
        detail === ""
          ? `failed to extract files (exit ${result.exitCode})`
          : `failed to extract files (exit ${result.exitCode}): ${detail}`,
      );
    }
  } catch (cause) {
    await instance.filesystem.remove(path).catch(() => undefined);
    throw cause;
  }
}

function entriesOf(files: readonly SandboxFile[]) {
  const absolute: TarFileEntry[] = [];
  const relative: TarFileEntry[] = [];

  for (const file of lastOfEachPath(files)) {
    const path = normalizedPath(file.path);

    if (path.startsWith("/")) {
      const name = stripLeadingSlashes(path);

      if (name === "") throw new Error(`cannot write file at root path: ${file.path}`);

      absolute.push({ name, contents: file.contents, mode: file.mode });
    } else {
      relative.push({ name: path, contents: file.contents, mode: file.mode });
    }
  }

  return { absolute, relative };
}

async function stageComputeFiles(
  instance: ProviderInstance,
  files: readonly SandboxFile[],
  signal: AbortSignal,
): Promise<string> {
  const { absolute, relative } = entriesOf(files);
  const [stray] = relative;

  if (stray !== undefined) throw new Error(`cannot stage a relative path: ${stray.name}`);

  return (await archiveStaged(instance, absolute, "/", signal)).landing;
}

async function writeComputeFiles(
  instance: ProviderInstance,
  files: readonly SandboxFile[],
  signal: AbortSignal,
): Promise<void> {
  const { absolute, relative } = entriesOf(files);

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
  stage: stageComputeFiles,
  read: readComputeFile,
};
