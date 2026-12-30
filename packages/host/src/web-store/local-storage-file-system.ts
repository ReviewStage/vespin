import { Effect, Layer, Option, Schema } from "effect";
import * as FileSystem from "effect/FileSystem";
import { systemError } from "effect/PlatformError";
import { WholeFileWrites } from "../effect/whole-file-writes.js";

export const FILES_KEY = "app.host.files";

type Files = Readonly<Record<string, string>>;

const FilesSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));

const decodeFiles = Schema.decodeUnknownOption(FilesSchema);

export function memoryStorage(): Storage {
  const items = new Map<string, string>();

  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, String(value));
    },
  };
}

export function tabStorage(): Storage {
  try {
    return window.localStorage;
  } catch (error) {
    console.warn("The browser blocks this site's storage; settings last only this tab.", error);

    return memoryStorage();
  }
}

interface HeldFiles {
  readonly text: string | null;
  readonly files: Files;
}

function heldFiles(storage: Storage) {
  let held: HeldFiles = { text: null, files: {} };

  return {
    read: (): Files => {
      const text = storage.getItem(FILES_KEY);

      if (text !== held.text) {
        held = { text, files: Option.getOrElse(decodeFiles(text), () => ({})) };
      }

      return held.files;
    },
    write: (files: Files): void => {
      const text = JSON.stringify(files);
      storage.setItem(FILES_KEY, text);
      held = { text, files };
    },
  };
}

function missing(method: string, path: string) {
  return systemError({
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
    _tag: "NotFound",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
    description: "No such file or directory",
    cause: Object.assign(new Error(`ENOENT: ${path}`), { code: "ENOENT" }),
  });
}

function refused(method: string, path: string, cause: unknown) {
  return systemError({
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
    _tag: "Unknown",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
    description: "The browser's storage refused the write",
    cause,
  });
}

function within(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);
}

export function localStorageFileSystem(
  storage: Storage = tabStorage(),
  landed?: () => Promise<void>,
): Layer.Layer<FileSystem.FileSystem> {
  const held = heldFiles(storage);

  const write = (method: string, path: string, files: Files) =>
    Effect.andThen(
      Effect.try({
        try: () => held.write(files),
        catch: (cause) => refused(method, path, cause),
      }),
      landed === undefined
        ? Effect.void
        : Effect.tryPromise({ try: landed, catch: (cause) => refused(method, path, cause) }),
    );

  const fileSystem = FileSystem.layerNoop({
    exists: (path) => Effect.sync(() => Object.hasOwn(held.read(), path)),
    readFileString: (path) =>
      Effect.suspend(() => {
        const files = held.read();

        return Object.hasOwn(files, path)
          ? Effect.succeed(files[path] ?? "")
          : Effect.fail(missing("readFileString", path));
      }),
    writeFileString: (path, data) =>
      Effect.suspend(() => write("writeFileString", path, { ...held.read(), [path]: data })),
    makeDirectory: () => Effect.void,
    chmod: (path) =>
      Effect.suspend(() =>
        Object.hasOwn(held.read(), path) ? Effect.void : Effect.fail(missing("chmod", path)),
      ),
    rename: (oldPath, newPath) =>
      Effect.suspend(() => {
        const files = held.read();

        if (!Object.hasOwn(files, oldPath)) return Effect.fail(missing("rename", oldPath));

        const { [oldPath]: moved = "", ...rest } = files;

        return write("rename", newPath, { ...rest, [newPath]: moved });
      }),
    remove: (path, options) =>
      Effect.suspend(() => {
        const files = held.read();

        const gone = Object.keys(files).filter((file) =>
          options?.recursive === true ? within(file, path) : file === path,
        );

        if (gone.length === 0) {
          return options?.force === true ? Effect.void : Effect.fail(missing("remove", path));
        }

        return write(
          "remove",
          path,
          Object.fromEntries(Object.entries(files).filter(([file]) => !gone.includes(file))),
        );
      }),
  });

  return Layer.merge(fileSystem, Layer.succeed(WholeFileWrites, true));
}
