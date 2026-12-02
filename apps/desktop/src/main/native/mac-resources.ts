import path from "node:path";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { appProcesses, type ElectronProcessName, readProcessTable } from "@repo/host";
import { MAC_PROCESS_KIND, type MacProcessKind, type MacResources } from "@repo/host/contract";
import { Duration, Effect, Layer, Result } from "effect";
import { app, type ProcessMetric } from "electron";
import { printed } from "./cli-install";

const HOST_NODE = path.join(path.dirname(process.resourcesPath), "Helpers", "node");

const LAUNCHD_PID = 1;

const ANSWER_WITHIN = Duration.seconds(5);

const spawner = Layer.provideMerge(
  NodeChildProcessSpawner.layer,
  Layer.mergeAll(NodeFileSystem.layer, NodePath.layer),
);

const KIND_OF_PROCESS_TYPE: Partial<Record<ProcessMetric["type"], MacProcessKind>> = {
  Browser: MAC_PROCESS_KIND.MAIN,
  Tab: MAC_PROCESS_KIND.RENDERER,
  GPU: MAC_PROCESS_KIND.GPU,
  Utility: MAC_PROCESS_KIND.UTILITY,
};

function electronProcesses(): Map<number, ElectronProcessName> {
  const named = new Map<number, ElectronProcessName>();

  for (const metric of app.getAppMetrics()) {
    const kind = KIND_OF_PROCESS_TYPE[metric.type];

    if (kind === undefined) continue;
    named.set(metric.pid, { kind, name: metric.name ?? metric.serviceName ?? metric.type });
  }

  return named;
}

export const readMacResources: Effect.Effect<MacResources> = Effect.gen(function* () {
  const table = yield* printed("ps", ["-axo", "pid=,ppid=,pcpu=,rss=,comm="], ANSWER_WITHIN);

  if (Result.isFailure(table)) return { processes: [] };
  const rows = readProcessTable(table.success);

  return {
    processes: appProcesses({
      table: rows,
      main: process.pid,
      host: rows.find((row) => row.command === HOST_NODE && row.parent === LAUNCHD_PID)?.pid,
      electron: electronProcesses(),
    }),
  };
}).pipe(Effect.provide(spawner));
