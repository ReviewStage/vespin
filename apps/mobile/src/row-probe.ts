// row-probe.ts -- rig-only probe, never merged: each list row's commits, counted per second by kind, written beside the busy account's answers for the rig to read (`busy-account/row-probe.json`).

import { File, Paths } from "expo-file-system";
import { hostStateRootIn } from "./host/expo-file-system.js";

/** Where the probe writes, beside `launch-load.json`. */
const PROBE_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/row-probe.json`;

/** Commits by row kind, by epoch second. */
const perSecond: Record<string, Record<string, number>> = {};
/** Time spent in each probed stage, by epoch second: how often it ran, its total and longest milliseconds, and the most items it walked. */
const stages: Record<
  string,
  Record<string, { n: number; ms: number; maxMs: number; maxSize: number }>
> = {};
/** The distinct rows that committed, by kind. */
const rows: Record<string, Set<string>> = {};
const startedAt = Date.now();
let writeTimer: ReturnType<typeof setTimeout> | undefined;

/** Writes the counts a second after the last commit, so the write stands apart from the commits it counts. */
function writeSoon(): void {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const distinct = Object.fromEntries(
      Object.entries(rows).map(([kind, ids]) => [kind, ids.size]),
    );

    try {
      new File(PROBE_FILE).writeSync(
        JSON.stringify({ startedAt, writtenAt: Date.now(), perSecond, distinct, stages }),
      );
    } catch (cause) {
      console.error("row-probe write failed", cause);
    }
  }, 1000);
}

/** Counts one commit of a row of `kind` whose id is `id`. */
function rowCommitted(kind: string, id: string): void {
  const second = String(Math.floor(Date.now() / 1000));
  const byKind = (perSecond[kind] ??= {});
  byKind[second] = (byKind[second] ?? 0) + 1;
  (rows[kind] ??= new Set()).add(id);
  writeSoon();
}

/** Counts one run of `stage` that took `ms` over `size` items. */
function stageTimed(stage: string, ms: number, size: number): void {
  const second = String(Math.floor(Date.now() / 1000));
  const byStage = (stages[stage] ??= {});
  const at = (byStage[second] ??= { n: 0, ms: 0, maxMs: 0, maxSize: 0 });
  at.n += 1;
  at.ms += ms;
  at.maxMs = Math.max(at.maxMs, ms);
  at.maxSize = Math.max(at.maxSize, size);
  writeSoon();
}

(globalThis as { __vespinStageProbe?: typeof stageTimed }).__vespinStageProbe = stageTimed;

// Note that the rows live in `@repo/ui-native`, which cannot import the app, so they call the probe through a global the app sets as it loads.
(globalThis as { __vespinRowProbe?: typeof rowCommitted }).__vespinRowProbe = rowCommitted;
