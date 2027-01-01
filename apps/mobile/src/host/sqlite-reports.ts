import type { SqliteErrorCode } from "@repo/host/sqlite-error-code";
import {
  type SqliteEvicted,
  type SqliteMigrated,
  type SqliteReportsSink,
  STORAGE_OUTCOME,
} from "@repo/host/storage-telemetry";
import type { addBreadcrumb, captureException } from "@sentry/react-native";
import type { SqliteTiming } from "./sqlite-timing.js";

const MECHANISM = { type: "auto.ios.sqlite", handled: true } as const;

const UNCLASSIFIED = "unclassified";

interface SentrySends {
  readonly addBreadcrumb: typeof addBreadcrumb;
  readonly captureException: typeof captureException;
}

export interface SqliteReporting extends SqliteReportsSink {
  readonly disk: (timing: SqliteTiming) => void;
}

export function sqliteReporting(sentry: SentrySends): SqliteReporting {
  const toldThisLaunch = new Set<SqliteErrorCode | undefined>();

  const migrated = ({ store, migration, milliseconds, outcome, code }: SqliteMigrated) => {
    const duration_ms = Math.round(milliseconds);

    if (outcome === STORAGE_OUTCOME.OK) {
      sentry.addBreadcrumb({
        category: "sqlite.migration",
        level: "info",
        message: `${store} ${migration}`,
        data: { duration_ms },
      });

      return;
    }

    const named = code ?? UNCLASSIFIED;

    sentry.captureException(new Error(`A SQLite migration failed: ${store} ${migration}`), {
      mechanism: MECHANISM,
      captureContext: {
        level: "error",
        fingerprint: ["ios.sqlite_migration", store, migration, named],
        tags: { sqlite_store: store, sqlite_migration: migration, sqlite_error_code: named },
        extra: { duration_ms },
      },
    });
  };

  const evicted = ({ evictedKinds, fileBytes }: SqliteEvicted) => {
    sentry.addBreadcrumb({
      category: "sqlite.eviction",
      level: "info",
      message: "The kept collections were over their budget",
      data: { evicted_kinds: evictedKinds, file_bytes: fileBytes },
    });
  };

  const disk = ({ statement, mode, ms, code }: SqliteTiming) => {
    if (code === undefined || toldThisLaunch.has(code)) return;
    toldThisLaunch.add(code);

    sentry.captureException(new Error(`SQLite failed: ${code}`), {
      mechanism: MECHANISM,
      captureContext: {
        level: "error",
        fingerprint: ["ios.sqlite_disk", code],
        tags: { sqlite_error_code: code, sqlite_statement: statement, sqlite_mode: mode },
        extra: { duration_ms: ms },
      },
    });
  };

  return { migrated, evicted, disk };
}
