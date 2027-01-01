import { AGENT_ACT_KIND } from "@repo/host/contract";
import { servePortTable } from "@repo/host/port-table";
import { afterEach, expect, test, vi } from "vitest";
import { actPort, installActPort } from "./app-bridge.js";
import { installSyncTelemetry } from "./sync-telemetry.js";

afterEach(() => vi.restoreAllMocks());

test("an act is measured by its name alone, its wait apart from the host's work", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const distribution = vi.fn();
  const ignored = () => undefined;
  const uninstall = installSyncTelemetry({ count: ignored, gauge: ignored, distribution });
  const { port1, port2 } = new MessageChannel();
  const uninstallPort = installActPort(port1);

  const asked = actPort()[AGENT_ACT_KIND.AGENTS_RENAME]({
    agentId: "agent-a",
    title: "a member's words",
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  now = 40;
  servePortTable(port2, {
    [AGENT_ACT_KIND.AGENTS_RENAME]: () => {
      now += 30;
    },
  });
  await asked;

  const measured = (phase: string) => ({
    unit: "millisecond",
    attributes: { link: "window_to_host", act: AGENT_ACT_KIND.AGENTS_RENAME, phase },
  });

  expect(distribution.mock.calls).toEqual([
    ["ipc.act.duration_ms", 40, measured("queue")],
    ["ipc.act.duration_ms", 30, measured("work")],
  ]);
  uninstallPort();
  uninstall();
  port1.close();
});
