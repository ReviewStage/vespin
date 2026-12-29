import { type Baseline, readBaseline } from "./baseline.ts";
import { TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

export const HOST_DATA_BASELINE = {
  UI_DATA: "ui-data-baseline.json",
  UI_OVERLAY: "ui-overlay-baseline.json",
  WHOLE_ON_MOVE: "whole-on-move-baseline.json",
  NATIVE_BRIDGE: "native-bridge-baseline.json",
} as const;

export type HostDataBaseline = (typeof HOST_DATA_BASELINE)[keyof typeof HOST_DATA_BASELINE];

export function readHostDataBaseline(name: HostDataBaseline): Baseline {
  return readBaseline(name);
}

const UI_TREES = [
  "packages/panel/",
  "apps/mobile/",
  "apps/desktop/src/renderer",
  "apps/web/src/",
] as const;

const NATIVE_TREES = ["apps/mobile/", "packages/ui-native/"] as const;

const LIVE_READ_TREES = ["packages/host/", "packages/service/"] as const;

const DATA_DOORS: ReadonlySet<string> = new Set([
  "packages/panel/src/live-reads.ts",
  "packages/panel/src/act-mutations.ts",
  "packages/panel/src/app-bridge.ts",
  "packages/panel/src/use-app-state.ts",
  "packages/panel/src/bundle-loader.ts",
  "apps/mobile/src/host/compose-mobile.ts",
]);

const STORAGE_DOORS: ReadonlySet<string> = new Set([
  "packages/panel/src/use-kept.ts",
  "packages/panel/src/kept-storage.ts",
]);

const WHOLE_ON_MOVE_PLUMBING: ReadonlySet<string> = new Set([
  "packages/service/src/live/live-read-binding.ts",
  "packages/service/src/live/serve.ts",
]);

function isWatchedIn(trees: readonly string[], file: string): boolean {
  return (
    trees.some((tree) => file.startsWith(tree)) &&
    TYPESCRIPT_SOURCE.test(file) &&
    !isTestOrSupportFile(file)
  );
}

export function isUiDataWatched(file: string): boolean {
  return isWatchedIn(UI_TREES, file) && !DATA_DOORS.has(file);
}

export function isUiOverlayWatched(file: string): boolean {
  return isWatchedIn(UI_TREES, file) && !STORAGE_DOORS.has(file);
}

export function isWholeOnMoveWatched(file: string): boolean {
  return isWatchedIn(LIVE_READ_TREES, file) && !WHOLE_ON_MOVE_PLUMBING.has(file);
}

export function isNativeBridgeWatched(file: string): boolean {
  return isWatchedIn(NATIVE_TREES, file);
}
