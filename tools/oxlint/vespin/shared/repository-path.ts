import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPOSITORY_ROOT = path.resolve(PLUGIN_DIRECTORY, "..", "..", "..");

export const UI_PACKAGE = "packages/ui/";

export function repositoryPathOf(filename: string): string {
  return path.relative(REPOSITORY_ROOT, filename).split(path.sep).join("/");
}

export const TYPESCRIPT_SOURCE = /\.(?:ts|tsx|mts)$/u;

export function readPluginFile(name: string): string {
  return readFileSync(path.join(PLUGIN_DIRECTORY, name), "utf8");
}

export function isUiFile(file: string): boolean {
  return file.startsWith(UI_PACKAGE);
}

export const UI_SURFACES_FILE = "ui-surfaces.json";

export const readUiSurfaces = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.NonEmptyArray(Schema.NonEmptyString)),
);

export const UI_SURFACE_ROOTS: readonly string[] = readUiSurfaces(readPluginFile(UI_SURFACES_FILE));

export function isUiSurface(file: string): boolean {
  return UI_SURFACE_ROOTS.some((root) => file.startsWith(root));
}

export function isSpecifierOf(source: string, from: string): boolean {
  return source === from || source.endsWith(`/${from}`);
}
