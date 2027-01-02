import { expect, it } from "vitest";
import { LAUNCH_PHASE, noteLaunchPhaseAt } from "./launch-phases.js";
import { LAUNCH_TRACE_END, launchTraceMarks } from "./launch-trace.js";

it("ends a timed-out launch at the timeout, never as ready or at the last phase it reached", () => {
  noteLaunchPhaseAt(LAUNCH_PHASE.SCREENS, 900);
  noteLaunchPhaseAt(LAUNCH_PHASE.COMMITTED, undefined);

  expect(
    launchTraceMarks(LAUNCH_TRACE_END.NOT_READY, { endMs: 10_000, activeMs: undefined }),
  ).toEqual([
    { name: "screens", ms: 900 },
    { name: "not_ready", ms: 10_000 },
  ]);

  expect(launchTraceMarks(LAUNCH_TRACE_END.LAUNCH, { endMs: 1_200, activeMs: 300 })).toEqual([
    { name: "screens", ms: 900 },
    { name: "ready", ms: 1_200 },
    { name: "active", ms: 300 },
  ]);
});
