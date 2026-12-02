export const LIVE_QUERY_GUARD_RULE = "vespin/live-query-through-window";

export const WINDOW_FILE = "apps/mobile/src/host/use-window.ts";

export const LIVE_QUERY_MODULE = "@tanstack/react-db";

export const LIVE_QUERY_HOOK = "useLiveQuery";

const WATCHED_TREES = ["apps/mobile/src/", "packages/ui-native/src/"] as const;

export function isWindowedSource(file: string): boolean {
  return WATCHED_TREES.some((tree) => file.startsWith(tree)) && file !== WINDOW_FILE;
}
