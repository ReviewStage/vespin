// file-type-look.ts -- the icon a file leads with on the phone, by its name, as the window's file tree resolves it (`@pierre/trees`' complete set): its type's art in its ink, from the app's asset catalog.

import {
  FILE_TYPE_BY_EXTENSION,
  FILE_TYPE_BY_NAME,
  FILE_TYPE_EXTENSION_OVERRIDES,
  FILE_TYPE_ICONS_FOLDER,
  type FileType,
} from "./tokens/file-type-icons.js";

/** The type of a file no rule names: a page. */
const DEFAULT_TYPE: FileType = "default";

/** The tables as maps, so a name such as "constructor" finds no type of an object's own. */
const BY_NAME: ReadonlyMap<string, FileType> = new Map(Object.entries(FILE_TYPE_BY_NAME));

const BY_EXTENSION: ReadonlyMap<string, FileType> = new Map(Object.entries(FILE_TYPE_BY_EXTENSION));

const EXTENSION_OVERRIDES: ReadonlyMap<string, FileType> = new Map(
  Object.entries(FILE_TYPE_EXTENSION_OVERRIDES),
);

/**
 * The type a file takes by its path, as the window's tree resolves it
 * (`resolveBuiltInFileIconToken`): by its whole name, then by each of its
 * extensions, longest first ("d.ts" before "ts"), the complete set's
 * override before the shared table, and a page where no rule names it.
 */
export function fileType(path: string): FileType {
  const name = (path.split("/").at(-1) ?? path).toLowerCase();
  const named = BY_NAME.get(name);

  if (named !== undefined) return named;
  const segments = name.split(".");

  for (let index = 1; index < segments.length; index += 1) {
    const extension = segments.slice(index).join(".");
    const type = EXTENSION_OVERRIDES.get(extension) ?? BY_EXTENSION.get(extension);

    if (type !== undefined) return type;
  }

  return DEFAULT_TYPE;
}

/** The asset catalog's name of a file's type icon, in its ink, light and dark, by its path. */
export function fileTypeAsset(path: string): string {
  return `${FILE_TYPE_ICONS_FOLDER}/${fileType(path)}`;
}
