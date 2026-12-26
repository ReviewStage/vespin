export const QUERY_HOOKS: ReadonlySet<string> = new Set([
  "useQuery",
  "useSuspenseQuery",
  "useInfiniteQuery",
  "useLiveQuery",
]);

export const STATUS_FIELDS: ReadonlySet<string> = new Set([
  "isPending",
  "isLoading",
  "isFetching",
  "isRefetching",
  "isInitialLoading",
  "status",
  "fetchStatus",
]);

const SHARED_HOOK = "packages/panel/src/live-reads.ts";

const WATCHED_ROOTS = ["packages/panel/src/", "apps/desktop/src/renderer/", "apps/web/src/"];

const ADMIN_ROOTS = ["packages/panel/src/admin/", "apps/web/src/admin/"];

const LIVE_READS_PACKAGE = "@repo/panel/live-reads";

export function isLiveReadsSource(source: string): boolean {
  return source === LIVE_READS_PACKAGE || source.endsWith("/live-reads.js");
}

export function watchesQueryStatus(file: string): boolean {
  return (
    WATCHED_ROOTS.some((root) => file.startsWith(root)) &&
    !ADMIN_ROOTS.some((root) => file.startsWith(root)) &&
    file !== SHARED_HOOK &&
    !/\.test\.tsx?$/u.test(file) &&
    !file.includes("/testing/")
  );
}
