import { expect, test, vi } from "vitest";
import { streamFrom } from "./act-stream.js";
import { installSyncTelemetry } from "./sync-telemetry.js";

const unopened = () => Promise.reject(new Error("a member's words"));

test("a window's stream counts its failures into the telemetry installed, and into none once removed", async () => {
  const count = vi.fn();
  const ignored = () => undefined;
  const uninstall = installSyncTelemetry({ count, gauge: ignored, distribution: ignored });
  const stop = streamFrom(unopened, ignored);

  await vi.waitFor(() =>
    expect(count.mock.calls).toEqual([
      ["sync.stream.failures", 1, { attributes: { kind: "unopened" } }],
    ]),
  );
  stop();
  uninstall();

  const opened = vi.fn(unopened);
  const stopLater = streamFrom(opened, ignored);
  await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  stopLater();
  expect(count).toHaveBeenCalledOnce();
});
