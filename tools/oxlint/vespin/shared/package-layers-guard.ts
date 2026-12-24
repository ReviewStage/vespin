import path from "node:path";

import { Schema } from "effect";

import { readPluginFile } from "./repository-path.ts";

export type PackageRows = Readonly<Record<string, readonly string[]>>;

export const PackageRowsSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Array(Schema.NonEmptyString),
);

const decodeRows = Schema.decodeUnknownSync(Schema.fromJsonString(PackageRowsSchema));

export const LAYERS_FILE = "layers.json";
export const LAYERS_BASELINE_FILE = "package-layers-baseline.json";

export const PACKAGE_LAYERS: PackageRows = decodeRows(readPluginFile(LAYERS_FILE));
export const PACKAGE_LAYERS_BASELINE: PackageRows = decodeRows(
  readPluginFile(LAYERS_BASELINE_FILE),
);

const PACKAGE_DIRECTORY = /^(?:apps|packages)\/[^/]+(?=\/)/u;
const PACKAGE_NAME = /^@repo\/[^/]+/u;

export function packageDirectoryOf(file: string): string | undefined {
  return PACKAGE_DIRECTORY.exec(file)?.[0];
}

function packageNameOf(directory: string): string {
  return directory.replace(/^packages\//u, "@repo/");
}

export function importedPackage(file: string, specifier: string): string | undefined {
  const own = packageDirectoryOf(file);
  if (own === undefined) return undefined;
  const target = specifier.startsWith(".")
    ? packageDirectoryOf(`${path.posix.join(path.posix.dirname(file), specifier)}/`)
    : PACKAGE_NAME.exec(specifier)?.[0];
  if (target === undefined) return undefined;
  const name = packageNameOf(target);
  return name === packageNameOf(own) ? undefined : name;
}

export function mayImport(rows: PackageRows, directory: string, name: string): boolean {
  return rows[directory]?.includes(name) === true;
}
