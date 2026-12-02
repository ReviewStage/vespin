import { ByteSize, Effect, Option } from "effect";
import * as FileSystem from "effect/FileSystem";
import { systemError } from "effect/PlatformError";

const MEMORY_OWNER = 501;

const PRIVATE_FOLDER: FileSystem.File.Info = {
  type: "Directory",
  mtime: Option.none(),
  atime: Option.none(),
  birthtime: Option.none(),
  dev: 0,
  ino: Option.none(),
  mode: 0o40700,
  nlink: Option.none(),
  uid: Option.some(MEMORY_OWNER),
  gid: Option.some(MEMORY_OWNER),
  rdev: Option.none(),
  size: ByteSize.bytes(0),
  blksize: Option.none(),
  blocks: Option.none(),
};

export function memoryFileSystem(overrides: Parameters<typeof FileSystem.layerNoop>[0] = {}) {
  const files = new Map<string, string>();

  const layer = FileSystem.layerNoop({
    exists: (path) => Effect.sync(() => files.has(path)),
    makeDirectory: () => Effect.void,
    chmod: () => Effect.void,
    stat: () => Effect.succeed(PRIVATE_FOLDER),
    readFileString: (path) =>
      Effect.suspend(() => {
        const held = files.get(path);

        return held === undefined
          ? Effect.fail(
              systemError({
                // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
                _tag: "NotFound",
                module: "FileSystem",
                method: "readFileString",
                pathOrDescriptor: path,
                cause: Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" }),
              }),
            )
          : Effect.succeed(held);
      }),
    writeFileString: (path, data) => Effect.sync(() => void files.set(path, data)),
    rename: (from, to) =>
      Effect.sync(() => {
        const held = files.get(from);
        files.delete(from);

        if (held !== undefined) files.set(to, held);
      }),
    remove: (path) => Effect.sync(() => void files.delete(path)),
    ...overrides,
  });

  return { files, layer };
}
