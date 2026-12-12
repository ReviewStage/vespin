import { InstaboxError, Sandbox as InstaboxSandbox } from "@insforge/instabox-sdk";
import { FileNotFoundError, Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import type { SandboxFileBytes } from "../compute-sandbox.js";
import type { SandboxFile } from "../vocabulary.js";

const INSTABOX_NOT_FOUND = "not_found";

const INSTABOX_WRITES_AT_ONCE = 8;

class NativeHandleMissing extends Error {
  override readonly name = "NativeHandleMissing";
}

function nativeOf<T>(instance: ProviderInstance, isNative: (native: unknown) => native is T): T {
  const native: unknown = instance.getInstance();

  if (!isNative(native)) throw new NativeHandleMissing("the sandbox's handle is not its SDK's");

  return native;
}

function isVercelSandbox(native: unknown): native is VercelSandbox {
  return native instanceof VercelSandbox;
}

function isSailbox(native: unknown): native is Sailbox {
  return native instanceof Sailbox;
}

function isInstaboxSandbox(native: unknown): native is InstaboxSandbox {
  return native instanceof InstaboxSandbox;
}

function lastOfEachPath(files: readonly SandboxFile[]): readonly SandboxFile[] {
  return [...new Map(files.map((file) => [file.path, file])).values()];
}

function byMode(files: readonly SandboxFile[]): ReadonlyMap<number, Record<string, Uint8Array>> {
  const groups = new Map<number, Record<string, Uint8Array>>();

  for (const file of lastOfEachPath(files)) {
    const group = groups.get(file.mode) ?? {};
    group[file.path] = file.contents;
    groups.set(file.mode, group);
  }

  return groups;
}

async function eachAtMost<A>(
  items: readonly A[],
  atOnce: number,
  signal: AbortSignal,
  act: (item: A) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failed = false;

  const lane = async () => {
    while (next < items.length && !failed) {
      signal.throwIfAborted();
      const item = items[next];
      next += 1;

      if (item !== undefined) {
        await act(item).catch((cause: unknown) => {
          failed = true;
          throw cause;
        });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, lane));
}

async function boundedBytes(
  chunks: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
): Promise<Uint8Array> {
  const kept: Uint8Array[] = [];
  let length = 0;

  if (maxBytes > 0) {
    for await (const chunk of chunks) {
      const taken = Buffer.from(chunk).subarray(0, maxBytes - length);
      kept.push(taken);
      length += taken.length;

      if (length >= maxBytes) break;
    }
  }

  return new Uint8Array(Buffer.concat(kept, length));
}

async function unlessMissing<A>(
  read: () => Promise<A>,
  missing: (cause: unknown) => boolean,
): Promise<A | undefined> {
  try {
    return await read();
  } catch (cause) {
    if (missing(cause)) return undefined;
    throw cause;
  }
}

export const vercelFileBytes: SandboxFileBytes = {
  write: (instance, files, signal) =>
    nativeOf(instance, isVercelSandbox).writeFiles(
      lastOfEachPath(files).map((file) => ({
        path: file.path,
        content: file.contents,
        mode: file.mode,
      })),
      { signal },
    ),
  read: async (instance, path, maxBytes, signal) => {
    const stream = await nativeOf(instance, isVercelSandbox).readFile({ path }, { signal });

    return stream === null ? undefined : boundedBytes(stream, maxBytes);
  },
};

export const sailFileBytes: SandboxFileBytes = {
  write: async (instance, files, signal) => {
    const sailbox = nativeOf(instance, isSailbox);

    for (const [mode, group] of byMode(files)) {
      signal.throwIfAborted();
      await sailbox.fs.writeFiles(group, { mode });
    }
  },
  read: (instance, path, maxBytes, signal) =>
    unlessMissing(
      async () => {
        signal.throwIfAborted();

        return boundedBytes(await nativeOf(instance, isSailbox).fs.readStream(path), maxBytes);
      },
      (cause) => cause instanceof FileNotFoundError,
    ),
};

export const instaboxFileBytes: SandboxFileBytes = {
  write: async (instance, files, signal) => {
    const sandbox = nativeOf(instance, isInstaboxSandbox);

    await eachAtMost(lastOfEachPath(files), INSTABOX_WRITES_AT_ONCE, signal, async (file) => {
      await sandbox.files.write(file.path, file.contents, { mode: file.mode, signal });
    });
  },
  read: (instance, path, maxBytes, signal) =>
    unlessMissing(
      async () =>
        boundedBytes(
          await nativeOf(instance, isInstaboxSandbox).files.readStream(path, { signal }),
          maxBytes,
        ),
      (cause) => cause instanceof InstaboxError && cause.code === INSTABOX_NOT_FOUND,
    ),
};
