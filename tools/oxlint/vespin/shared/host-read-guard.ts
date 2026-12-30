import { ACT_USE, PORT_ACT_USE } from "../../../../packages/host/src/contract/kinds.ts";
import { type Baseline, readBaseline } from "./baseline.ts";
import { isUiSurface, TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

const READ_FILES: ReadonlySet<string> = new Set([
  "packages/panel/src/host-data.tsx",
  "packages/panel/src/live-reads.ts",
]);

const DOOR_FILE = "packages/panel/src/act-stream.ts";

const DOOR_MODULE = /(?:^|\/)act-stream(?:\.[cm]?[jt]s)?$/u;

export function isWatchedSource(file: string): boolean {
  return (
    isUiSurface(file) &&
    TYPESCRIPT_SOURCE.test(file) &&
    !isTestOrSupportFile(file) &&
    !READ_FILES.has(file)
  );
}

export function isHoldDoor(file: string): boolean {
  return file === DOOR_FILE;
}

export function namesHoldDoor(specifier: string): boolean {
  return DOOR_MODULE.test(specifier);
}

export const FOLLOW_OPENERS: ReadonlySet<string> = new Set(["streamFrom", "followStream"]);

export const HOST_READ_BASELINE_FILE = "host-read-baseline.json";

export const HOST_READ_BASELINE: Baseline = readBaseline(HOST_READ_BASELINE_FILE);

const READ_KINDS: ReadonlySet<string> = new Set(
  Object.entries(PORT_ACT_USE)
    .filter(([, use]) => use === ACT_USE.READ)
    .map(([name]) => name),
);

export function isReadKind(name: string): boolean {
  return READ_KINDS.has(name);
}
