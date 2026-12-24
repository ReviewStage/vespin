import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import type { ESTree } from "@oxlint/plugins";
import { Schema } from "effect";

import {
  importedPackage,
  LAYERS_BASELINE_FILE,
  LAYERS_FILE,
  mayImport,
  PACKAGE_LAYERS,
  PACKAGE_LAYERS_BASELINE,
  type PackageRows,
  PackageRowsSchema,
  packageDirectoryOf,
  specifierOf,
} from "../shared/package-layers-guard.ts";
import { baseCommit, fileAt } from "./base-file.ts";
import { type RepositoryGuard, readJson, readText, record } from "./guard.ts";
import { readModule } from "./module-graph.ts";

const BASELINE_PATH = `tools/oxlint/vespin/${LAYERS_BASELINE_FILE}`;

const BASE_VARIABLE = "PACKAGE_LAYERS_BASELINE_BASE";

const MANIFEST = /^(?:apps|packages)\/[^/]+\/package\.json$/u;

const SOURCE = /\.[cm]?[jt]sx?$/u;

const QUOTED = /["'`]([^"'`\n]+)["'`]/gu;

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

function trackedFiles(root: string): readonly string[] {
  const listed = spawnSync("git", ["ls-files", "-z", "--", "apps", "packages"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  return listed.stdout
    .split("\0")
    .filter((file) => file !== "" && existsSync(path.join(root, file)));
}

function manifestEdges(root: string, manifest: string): readonly string[] {
  const contents = readJson(root, manifest);
  const names = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(record(contents[field] ?? {}, `${manifest}'s ${field}`)),
  );
  return [...new Set(names)].filter((name) => importedPackage(manifest, name) !== undefined);
}

function specifiersIn(program: unknown): readonly string[] {
  const found: string[] = [];
  const visit = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    if ("type" in value) {
      const specifier = specifierOf(value as ESTree.Node);
      if (specifier !== undefined) found.push(specifier);
    }
    for (const child of Object.values(value)) visit(child);
  };
  visit(program);
  return found;
}

function baselinedImports(
  root: string,
  files: readonly string[],
  baseline: PackageRows,
): PackageRows {
  const found = new Map<string, Set<string>>();
  for (const file of files) {
    const directory = packageDirectoryOf(file);
    const row = directory === undefined ? undefined : baseline[directory];
    if (directory === undefined || row === undefined || !SOURCE.test(file)) continue;
    const seen = found.get(directory) ?? new Set<string>();
    found.set(directory, seen);
    if (seen.size === row.length) continue;
    const unseen = (specifier: string): string | undefined => {
      const name = importedPackage(file, specifier);
      return name !== undefined && row.includes(name) && !seen.has(name) ? name : undefined;
    };
    const quoted = [...readText(root, file).matchAll(QUOTED)];
    if (!quoted.some(([, text = ""]) => unseen(text) !== undefined)) continue;
    for (const specifier of specifiersIn(readModule(path.join(root, file)).program)) {
      const name = unseen(specifier);
      if (name !== undefined) seen.add(name);
    }
  }
  return Object.fromEntries([...found].map(([directory, names]) => [directory, [...names]]));
}

export function layerProblems(
  root: string,
  files: readonly string[],
  layers: PackageRows,
  baseline: PackageRows,
): readonly string[] {
  const problems: string[] = [];
  for (const manifest of files.filter((file) => MANIFEST.test(file))) {
    const directory = path.posix.dirname(manifest);
    if (layers[directory] === undefined) {
      problems.push(`${directory} has no row in ${LAYERS_FILE}: add one`);
      continue;
    }
    for (const name of manifestEdges(root, manifest)) {
      if (mayImport(layers, directory, name) || mayImport(baseline, directory, name)) continue;
      problems.push(`${manifest} depends on ${name}, which its row in ${LAYERS_FILE} refuses`);
    }
  }
  const standing = baselinedImports(root, files, baseline);
  for (const [directory, names] of Object.entries(baseline)) {
    for (const name of names) {
      if (mayImport(layers, directory, name)) {
        problems.push(`${BASELINE_PATH} names ${directory} → ${name}, which is allowed: delete it`);
      } else if (!mayImport(standing, directory, name)) {
        problems.push(
          `${BASELINE_PATH} names ${directory} → ${name}, which no file imports: delete it`,
        );
      }
    }
  }
  return problems.sort();
}

export function grownEdges(
  current: PackageRows,
  before: PackageRows,
  stoodBefore: (directory: string) => boolean,
): readonly string[] {
  return Object.entries(current).flatMap(([directory, names]) =>
    stoodBefore(directory)
      ? names
          .filter((name) => !mayImport(before, directory, name))
          .map(
            (name) => `${BASELINE_PATH} adds ${directory} → ${name}, which its base did not hold`,
          )
      : [],
  );
}

function grownProblems(root: string): readonly string[] {
  const base = baseCommit(BASE_VARIABLE, root);
  const before = base === undefined ? undefined : fileAt(root, base, BASELINE_PATH);
  if (base === undefined || before === undefined) return [];
  return grownEdges(
    PACKAGE_LAYERS_BASELINE,
    Schema.decodeUnknownSync(Schema.fromJsonString(PackageRowsSchema))(before),
    (directory) => fileAt(root, base, `${directory}/package.json`) !== undefined,
  );
}

export const packageLayersGuard: RepositoryGuard = {
  holds: `each package depends only on what its row in ${LAYERS_FILE} lists, and ${LAYERS_BASELINE_FILE} only shrinks: a package new to the repository may bring edges, and one that stood before may not`,
  problems: async (root) => [
    ...layerProblems(root, trackedFiles(root), PACKAGE_LAYERS, PACKAGE_LAYERS_BASELINE),
    ...grownProblems(root),
  ],
};
