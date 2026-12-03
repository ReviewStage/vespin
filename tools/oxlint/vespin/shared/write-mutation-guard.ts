import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

import { ACT_USE, PORT_ACT_USE } from "../../../../packages/host/src/contract/kinds.ts";
import type { Baseline } from "./baseline.ts";

export const WRITE_MUTATION_GUARD_RULE = "vespin/write-through-mutation";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PORT_CALLERS: ReadonlySet<string> = new Set([
  "packages/panel/src/act.ts",
  "packages/panel/src/act-mutations.ts",
]);

export const ACT_SENDERS: ReadonlySet<string> = new Set([
  "askAct",
  "tellAct",
  "pressAct",
  "sendAct",
]);

const MUTATION_OPTIONS = "mutationOptions";

const MUTATION_NAMED = /Mutation$/u;

export function holdsMutation(callee: string): boolean {
  return callee === MUTATION_OPTIONS || MUTATION_NAMED.test(callee);
}

const WRITE_KINDS: ReadonlySet<string> = new Set(
  Object.entries(PORT_ACT_USE)
    .filter(([, use]) => use === ACT_USE.WRITE)
    .map(([name]) => name),
);

export function isWriteKind(name: string): boolean {
  return WRITE_KINDS.has(name);
}

export function isPortCaller(file: string): boolean {
  return PORT_CALLERS.has(file);
}

const BaselineSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
);

export const WRITE_MUTATION_BASELINE: Baseline = Schema.decodeUnknownSync(
  Schema.fromJsonString(BaselineSchema),
)(readFileSync(path.join(PLUGIN_DIRECTORY, "write-mutation-baseline.json"), "utf8"));
