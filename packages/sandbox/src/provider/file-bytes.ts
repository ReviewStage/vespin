import { InstaboxError, Sandbox as InstaboxSandbox } from "@insforge/instabox-sdk";
import { FileNotFoundError, Sailbox } from "@sailresearch/sdk";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import type { ProviderInstance } from "computesdk";
import type { SandboxFileBytes } from "../compute-sandbox.js";

const INSTABOX_NOT_FOUND = "not_found";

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

async function boundedBytes(
  chunks: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
): Promise<Uint8Array> {
  const kept: Uint8Array[] = [];
  let length = 0;

  for await (const chunk of chunks) {
    if (length >= maxBytes) break;
    const taken = Buffer.from(chunk).subarray(0, maxBytes - length);
    kept.push(taken);
    length += taken.length;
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
  write: (instance, files) =>
    nativeOf(instance, isVercelSandbox).writeFiles(
      files.map((file) => ({ path: file.path, content: file.contents, mode: file.mode })),
    ),
  read: async (instance, path, maxBytes) => {
    const stream = await nativeOf(instance, isVercelSandbox).readFile({ path });

    return stream === null ? undefined : boundedBytes(stream, maxBytes);
  },
};

export const sailFileBytes: SandboxFileBytes = {
  write: async (instance, files) => {
    const sailbox = nativeOf(instance, isSailbox);

    for (const file of files) {
      await sailbox.fs.write(file.path, file.contents, { mode: file.mode });
    }
  },
  read: (instance, path, maxBytes) =>
    unlessMissing(
      async () => boundedBytes(await nativeOf(instance, isSailbox).fs.readStream(path), maxBytes),
      (cause) => cause instanceof FileNotFoundError,
    ),
};

export const instaboxFileBytes: SandboxFileBytes = {
  write: async (instance, files) => {
    const sandbox = nativeOf(instance, isInstaboxSandbox);

    for (const file of files) {
      await sandbox.files.write(file.path, file.contents, { mode: file.mode });
    }
  },
  read: (instance, path, maxBytes) =>
    unlessMissing(
      async () =>
        boundedBytes(await nativeOf(instance, isInstaboxSandbox).files.readStream(path), maxBytes),
      (cause) => cause instanceof InstaboxError && cause.code === INSTABOX_NOT_FOUND,
    ),
};
