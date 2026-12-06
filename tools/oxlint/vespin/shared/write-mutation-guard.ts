import { ACT_USE, PORT_ACT_USE } from "../../../../packages/host/src/contract/kinds.ts";
import { type Baseline, readBaseline } from "./baseline.ts";

export const WRITE_MUTATION_GUARD_RULE = "vespin/write-through-mutation";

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

export const WRITE_MUTATION_BASELINE: Baseline = readBaseline("write-mutation-baseline.json");
