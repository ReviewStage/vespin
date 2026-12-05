#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const WORKSPACE_PARENTS = ["apps", "packages", "tools"];
const EXTRA_WORKSPACES = ["tools/oxlint/vespin"];
const PACKAGE_BASE = "tsconfig.package.json";
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies"];

function workspaceDirectories() {
  const listed = WORKSPACE_PARENTS.flatMap((parent) =>
    readdirSync(path.join(ROOT, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(parent, entry.name)),
  );

  return [...listed, ...EXTRA_WORKSPACES].filter((directory) =>
    existsSync(path.join(ROOT, directory, "package.json")),
  );
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function workspacesByName(directories) {
  const byName = new Map();

  for (const directory of directories) {
    byName.set(readJson(path.join(ROOT, directory, "package.json")).name, directory);
  }

  return byName;
}

function expectedReferences(directory, byName) {
  const manifest = readJson(path.join(ROOT, directory, "package.json"));
  const names = new Set(DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest[field] ?? {})));

  return [...names]
    .flatMap((name) => {
      const target = byName.get(name);

      const typed =
        target !== undefined &&
        name !== manifest.name &&
        existsSync(path.join(ROOT, target, "tsconfig.json"));

      return typed ? [{ path: path.relative(directory, target) }] : [];
    })
    .sort((left, right) => left.path.localeCompare(right.path));
}

function referenceProblems(directory, references) {
  return references
    .filter((reference) => {
      const target = path.join(directory, reference.path);
      const config = readJson(path.join(ROOT, target, "tsconfig.json"));

      return !String(config.extends ?? "").endsWith(PACKAGE_BASE);
    })
    .map(
      (reference) =>
        `${directory} imports ${reference.path}, which does not extend ${PACKAGE_BASE}`,
    );
}

function main(check) {
  const directories = workspaceDirectories();
  const byName = workspacesByName(directories);
  const problems = [];

  for (const directory of directories) {
    const file = path.join(ROOT, directory, "tsconfig.json");

    if (!existsSync(file)) continue;

    const config = readJson(file);
    const references = expectedReferences(directory, byName);
    problems.push(...referenceProblems(directory, references));

    if (JSON.stringify(config.references ?? []) === JSON.stringify(references)) continue;

    if (check) {
      problems.push(`${directory}/tsconfig.json: references do not match its package.json`);
    } else {
      const { references: _, ...rest } = config;
      const next = references.length > 0 ? { ...rest, references } : rest;
      writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
    }
  }

  if (problems.length > 0) {
    process.stderr.write(
      `error: ${problems.join("\n")}\nRun \`node scripts/tsconfig-references.mjs\` to rewrite the references.\n`,
    );
    process.exitCode = 1;
  }
}

main(process.argv.includes("--check"));
