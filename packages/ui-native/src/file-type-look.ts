import {
  FILE_TYPE_BY_EXTENSION,
  FILE_TYPE_BY_NAME,
  FILE_TYPE_EXTENSION_OVERRIDES,
  FILE_TYPE_ICONS_FOLDER,
  type FileType,
} from "./tokens/file-type-icons.js";

const DEFAULT_TYPE: FileType = "default";

const BY_NAME: ReadonlyMap<string, FileType> = new Map(Object.entries(FILE_TYPE_BY_NAME));

const BY_EXTENSION: ReadonlyMap<string, FileType> = new Map(Object.entries(FILE_TYPE_BY_EXTENSION));

const EXTENSION_OVERRIDES: ReadonlyMap<string, FileType> = new Map(
  Object.entries(FILE_TYPE_EXTENSION_OVERRIDES),
);

function fileType(path: string): FileType {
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

export function fileTypeAsset(path: string): string {
  return `${FILE_TYPE_ICONS_FOLDER}/${fileType(path)}`;
}
