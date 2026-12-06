import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";

export const QUERY_STATUS_GUARD_RULE = "vespin/no-query-status-gate";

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

const ExceptionsSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Struct({ task: Schema.NonEmptyString, reason: Schema.NonEmptyString }),
);

export const QUERY_STATUS_EXCEPTIONS: Readonly<
  Record<string, { readonly task: string; readonly reason: string }>
> = Schema.decodeUnknownSync(ExceptionsSchema)(
  JSON.parse(readPluginFile("query-status-exceptions.json")),
);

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
