import {
  defineMetric,
  METRIC_KIND,
  METRIC_UNIT,
  SyncTelemetry,
  type SyncTelemetrySink,
} from "@repo/sync";
import { Effect, Record } from "effect";
import { BRIDGE_CHANNEL, type InvokeChannel } from "./bridge-channels.js";
import { actPortContract } from "./contract/index.js";
import type { IpcTimed, IpcTiming } from "./ipc-timing.js";

export const IPC_LINK = {
  WINDOW_TO_HOST: "window_to_host",
  MAIN_TO_HOST: "main_to_host",
  HOST_TO_MAIN: "host_to_main",
} as const;

export type IpcLink = (typeof IPC_LINK)[keyof typeof IPC_LINK];

const PROCESS_ACTS = [
  "shell",
  "online",
  "focused",
  "suspended",
  "woke",
  "drawn",
  "windowMoved",
  "windowGone",
  "push",
  "noticeEnded",
  "recordEvent",
  "tasksPage",
  "computerPermissions",
  "workingAgents",
  "commandPids",
  "stood",
  "stopped",
  "report",
  "openExternal",
  "sealAvailable",
  "seal",
  "unseal",
  "loginItemStatus",
  "setLoginItem",
  "inApplications",
  "postNotice",
  "badge",
  "chime",
  "focusPanels",
  "showPlace",
  "askBeforeSignOut",
  "openAtLogin",
  "follow",
  "gatePassed",
] as const;

const ACTS = [...Record.keys(actPortContract), ...PROCESS_ACTS];

export type IpcAct = (typeof ACTS)[number];

const PHASE = { QUEUE: "queue", WORK: "work" } as const;

const PHASES = Object.values(PHASE);

const ACT_DURATION = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "ipc.act.duration_ms",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { link: Object.values(IPC_LINK), act: ACTS, phase: PHASES },
});

const INVOKE_DURATION = defineMetric({
  kind: METRIC_KIND.DISTRIBUTION,
  name: "ipc.invoke.duration_ms",
  unit: METRIC_UNIT.MILLISECOND,
  attributes: { channel: [BRIDGE_CHANNEL.readDroppedFile.channel], phase: PHASES },
});

export function actsTimedInto(link: IpcLink, telemetry: () => SyncTelemetrySink): IpcTimed<IpcAct> {
  return (act, { queueMs, workMs }) => {
    const sink = telemetry();
    sink.distribution(ACT_DURATION, queueMs, { link, act, phase: PHASE.QUEUE });
    sink.distribution(ACT_DURATION, workMs, { link, act, phase: PHASE.WORK });
  };
}

export const actsTimed = (link: IpcLink): Effect.Effect<IpcTimed<IpcAct>> =>
  Effect.map(SyncTelemetry, (telemetry) => actsTimedInto(link, () => telemetry));

export const invokeTimed = (
  channel: InvokeChannel,
  { queueMs, workMs }: IpcTiming,
): Effect.Effect<void> =>
  Effect.map(SyncTelemetry, (telemetry) => {
    telemetry.distribution(INVOKE_DURATION, queueMs, { channel, phase: PHASE.QUEUE });
    telemetry.distribution(INVOKE_DURATION, workMs, { channel, phase: PHASE.WORK });
  });
