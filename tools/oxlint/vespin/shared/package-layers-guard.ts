import path from "node:path";

import type { ESTree } from "@oxlint/plugins";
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

function staticText(node: ESTree.Node | null | undefined): string | undefined {
  if (node?.type === "Literal") return typeof node.value === "string" ? node.value : undefined;
  if (node?.type !== "TemplateLiteral" || node.expressions.length > 0) return undefined;
  return node.quasis[0]?.value.raw;
}

export function specifierOf(node: ESTree.Node): string | undefined {
  switch (node.type) {
    case "ImportDeclaration":
    case "ExportAllDeclaration":
    case "ExportNamedDeclaration":
    case "ImportExpression":
    case "TSImportType":
      return staticText(node.source);
    case "TSExternalModuleReference":
      return staticText(node.expression);
    case "CallExpression":
      return node.callee.type === "Identifier" && node.callee.name === "require"
        ? staticText(node.arguments[0])
        : undefined;
    default:
      return undefined;
  }
}

export function mayImport(rows: PackageRows, directory: string, name: string): boolean {
  return rows[directory]?.includes(name) === true;
}
