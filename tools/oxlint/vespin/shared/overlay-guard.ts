import { type Baseline, readBaseline } from "./baseline.ts";
import { TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

export const OVERLAY_GUARD_RULE = "vespin/overlay-through-helper";

const OVERLAY_DOORS: ReadonlySet<string> = new Set([
  "packages/sync/src/overlay.ts",
  "packages/sync/src/entity-pool.ts",
]);

const WATCHED_TREE = /^(?:packages|apps)\//u;

const GENERATED_TREE = "packages/agent-runner/src/codex-protocol/";

export const OPTIMISTIC_HOOK = "useOptimistic";

export const QUERY_CACHE_WRITERS: ReadonlySet<string> = new Set(["setQueryData", "setQueriesData"]);

export const COLLECTION_WRITERS: ReadonlySet<string> = new Set(["insert", "update", "delete"]);

const COLLECTION_NAMED = /collection$/iu;

export function namesCollection(name: string): boolean {
  return COLLECTION_NAMED.test(name);
}

export function isOverlayWatched(file: string): boolean {
  return (
    WATCHED_TREE.test(file) &&
    !file.startsWith(GENERATED_TREE) &&
    TYPESCRIPT_SOURCE.test(file) &&
    !isTestOrSupportFile(file) &&
    !OVERLAY_DOORS.has(file)
  );
}

export const OVERLAY_BASELINE: Baseline = readBaseline("overlay-baseline.json");
