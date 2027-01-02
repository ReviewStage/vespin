import { Effect, type Layer } from "effect";
import * as FileSystem from "effect/FileSystem";
import { systemError } from "effect/PlatformError";

const FILE_SCHEME = "file://";

interface ExpoDirectory {
  readonly exists: boolean;
  create(options: { readonly intermediates: boolean; readonly idempotent: boolean }): void;
  list(): readonly unknown[];
  delete(): void;
}

interface ExpoFile<Self> {
  readonly exists: boolean;
  readonly parentDirectory: ExpoDirectory;
  textSync(): string;
  writeSync(content: string | Uint8Array): void;
  moveSync(destination: Self, options: { readonly overwrite: boolean }): void;
  delete(): void;
}

export interface ExpoFiles<Kind extends ExpoFile<Kind>> {
  readonly File: new (uri: string) => Kind;
  readonly Directory: new (uri: string) => ExpoDirectory;
}

export function hostStateRootIn(documentUri: string): string {
  return `${plainPath(documentUri)}/host`;
}

function plainPath(uri: string): string {
  const path = uri.startsWith(FILE_SCHEME) ? uri.slice(FILE_SCHEME.length) : uri;

  return path.endsWith("/") ? path.slice(0, -1) : path;
}

export function fileUri(path: string): string {
  return path.startsWith(FILE_SCHEME) ? path : `${FILE_SCHEME}${path}`;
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

function standing(method: string, path: string) {
  return systemError({
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
    _tag: "AlreadyExists",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
    description: "File exists",
    cause: Object.assign(new Error(`EEXIST: ${path}`), { code: "EEXIST" }),
  });
}

function refused(method: string, path: string, cause: unknown) {
  return systemError({
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
    _tag: "Unknown",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
    description: "The device's file system refused the call",
    cause,
  });
}

const attempt = <A>(method: string, path: string, run: () => A) =>
  Effect.try({ try: run, catch: (cause) => refused(method, path, cause) });

export function expoFileSystem<Kind extends ExpoFile<Kind>>({
  File,
  Directory,
}: ExpoFiles<Kind>): Layer.Layer<FileSystem.FileSystem> {
  const fileAt = (path: string) => new File(fileUri(path));
  const directoryAt = (path: string) => new Directory(fileUri(path));
  const exists = (path: string) => fileAt(path).exists || directoryAt(path).exists;

  return FileSystem.layerNoop({
    exists: (path) => attempt("exists", path, () => exists(path)),
    readFileString: (path) =>
      Effect.suspend(() => {
        const file = fileAt(path);

        return file.exists
          ? attempt("readFileString", path, () => file.textSync())
          : Effect.fail(missing("readFileString", path));
      }),
    writeFileString: (path, data) =>
      attempt("writeFileString", path, () => {
        const file = fileAt(path);
        file.parentDirectory.create({ intermediates: true, idempotent: true });
        file.writeSync(data);
      }),
    writeFile: (path, data, options) =>
      Effect.suspend(() => {
        if (options?.flag === "wx" && exists(path)) return Effect.fail(standing("writeFile", path));

        return attempt("writeFile", path, () => {
          const file = fileAt(path);
          file.parentDirectory.create({ intermediates: true, idempotent: true });
          file.writeSync(data);
        });
      }),
    makeDirectory: (path, options) =>
      attempt("makeDirectory", path, () =>
        directoryAt(path).create({ intermediates: options?.recursive === true, idempotent: true }),
      ),
    chmod: (path) =>
      Effect.suspend(() => (exists(path) ? Effect.void : Effect.fail(missing("chmod", path)))),
    rename: (oldPath, newPath) =>
      Effect.suspend(() => {
        const from = fileAt(oldPath);

        if (!from.exists) return Effect.fail(missing("rename", oldPath));

        return attempt("rename", newPath, () => {
          from.moveSync(fileAt(newPath), { overwrite: true });
        });
      }),
    remove: (path, options) =>
      Effect.suspend(() => {
        const file = fileAt(path);
        const directory = directoryAt(path);

        if (file.exists) return attempt("remove", path, () => file.delete());

        if (directory.exists) {
          if (options?.recursive !== true && directory.list().length > 0) {
            return Effect.fail(refused("remove", path, new Error(`ENOTEMPTY: ${path}`)));
          }

          return attempt("remove", path, () => directory.delete());
        }

        return options?.force === true ? Effect.void : Effect.fail(missing("remove", path));
      }),
  });
}
