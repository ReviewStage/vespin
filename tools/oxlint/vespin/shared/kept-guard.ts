import { Schema } from "effect";

import { type Baseline, readBaseline } from "./baseline.ts";
import { readPluginFile } from "./repository-path.ts";

export const KEPT_GUARD_RULE = "vespin/no-direct-view-storage";

const DOOR_FILES: ReadonlySet<string> = new Set([
  "packages/panel/src/use-kept.ts",
  "packages/panel/src/kept-storage.ts",
]);

export function isDoorFile(repositoryPath: string): boolean {
  return DOOR_FILES.has(repositoryPath);
}

export const STORAGE_OBJECTS: ReadonlySet<string> = new Set(["localStorage", "sessionStorage"]);

export function isKeptStorageModule(source: unknown): boolean {
  return typeof source === "string" && /(?:^|\/)kept-storage(?:\.[cm]?[jt]s)?$/u.test(source);
}

const ReasonsSchema = Schema.Record(Schema.NonEmptyString, Schema.NonEmptyString);

export const NOT_VIEW_STORAGE: Readonly<Record<string, string>> = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReasonsSchema),
)(readPluginFile("kept-storage-allowed.json"));

export const KEPT_STORAGE_BASELINE: Baseline = readBaseline("kept-storage-baseline.json");
