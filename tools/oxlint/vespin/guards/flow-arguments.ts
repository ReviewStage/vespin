import { readdirSync } from "node:fs";
import path from "node:path";

import { parseAllDocuments } from "yaml";

import { type RepositoryGuard, readText } from "./guard.ts";

const FLOWS = "apps/mobile/maestro";

function untypedValues(value: unknown, name: string): readonly string[] {
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return [`${name} reads as ${String(value)}`];
  if (typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) => untypedValues(item, `${name}.${key}`));
}

function untypedArguments(value: unknown): readonly string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === "arguments" ? untypedValues(item, key) : untypedArguments(item),
  );
}

export function flowArgumentProblems(file: string, text: string): readonly string[] {
  return [...parseAllDocuments(text, { version: "1.1" })].flatMap((document) => {
    const [error] = document.errors;
    const found = error === undefined ? untypedArguments(document.toJS()) : [error.message];
    return found.map((problem) => `${file}: ${problem}`);
  });
}

export const flowArgumentsGuard: RepositoryGuard = {
  holds:
    "a Maestro flow passes no launchApp argument YAML reads as a boolean, number, or null, which Maestro does not hand to the app as written: quote it as a string",
  problems: async (root) =>
    readdirSync(path.join(root, FLOWS), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".yaml"))
      .sort()
      .flatMap((file) => {
        const named = `${FLOWS}/${file.split(path.sep).join("/")}`;
        return flowArgumentProblems(named, readText(root, named));
      }),
};
