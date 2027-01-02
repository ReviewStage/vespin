import { PRODUCT_READY_AFTER } from "@repo/features/analytics";
import { LAUNCH_PHASE, launchPhaseMs, launchStood } from "./launch-phases.js";

export const LAUNCH_TRACE_END = { ...PRODUCT_READY_AFTER, NOT_READY: "not_ready" } as const;

export type LaunchTraceEnd = (typeof LAUNCH_TRACE_END)[keyof typeof LAUNCH_TRACE_END];

export interface LaunchTimes {
  readonly endMs: number;
  readonly activeMs: number | undefined;
}

interface LaunchMark {
  readonly name: string;
  readonly ms: number;
}

const LAUNCH_MARK = { READY: "ready", STOOD: "stood", ACTIVE: "active" } as const;

export function launchTraceMarks(end: LaunchTraceEnd, times: LaunchTimes): readonly LaunchMark[] {
  return [
    ...Object.values(LAUNCH_PHASE).map((phase) => ({ name: phase, ms: launchPhaseMs(phase) })),
    { name: LAUNCH_MARK.STOOD, ms: launchStood()?.ms },
    {
      name: end === LAUNCH_TRACE_END.NOT_READY ? end : LAUNCH_MARK.READY,
      ms: times.endMs,
    },
    { name: LAUNCH_MARK.ACTIVE, ms: times.activeMs },
  ].flatMap(({ name, ms }) => (ms === undefined ? [] : [{ name, ms }]));
}
