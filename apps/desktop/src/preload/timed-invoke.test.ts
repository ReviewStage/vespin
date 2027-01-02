import { BRIDGE_CHANNEL } from "@repo/host/bridge-channels";
import { invokeTimed } from "@repo/host/ipc-metrics";
import { ipcTiming } from "@repo/host/ipc-timing";
import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import type { UnparsedWireValue } from "@repo/wire";
import { Effect } from "effect";
import type { IpcMainInvokeEvent } from "electron";
import { afterEach, expect, test, vi } from "vitest";
import { registerBridgeHost } from "../main/bridge-host";
import { timedInvoke } from "./timed-invoke";

type Heard = (
  event: IpcMainInvokeEvent,
  ...args: readonly UnparsedWireValue[]
) => Promise<UnparsedWireValue> | undefined;

afterEach(() => vi.restoreAllMocks());

test("an invoke is measured by its channel alone, its wait apart from main's work", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const telemetry = recordingTelemetry();
  const channels = new Map<string, Heard>();
  const hear = (channel: string, heard: Heard) => void channels.set(channel, heard);
  // SAFETY: the host reads only the sender of an event, and hands it to handlers that ignore it.
  const event = {} as IpcMainInvokeEvent;
  const bytes = new Uint8Array([1, 2]);

  registerBridgeHost({
    // SAFETY: the host only registers its listeners here.
    ipcMain: { handle: hear, on: hear } as never,
    trustedSender: () => {
      now += 40;

      return true;
    },
    answers: {
      readDroppedFile: () => {
        now += 30;

        return bytes;
      },
    },
    reports: {
      reportOnline: () => undefined,
      grantDroppedFiles: () => undefined,
      notifyReady: () => undefined,
      reportInvoke: (_context, channel, roundTripMs, workMs) =>
        Effect.runSync(
          Effect.provide(invokeTimed(channel, ipcTiming(roundTripMs, workMs)), telemetry.layer),
        ),
    },
  });

  const invoke = timedInvoke({
    invoke: async (channel, ...args) => channels.get(channel)?.(event, ...args),
    send: (channel, ...args) => void channels.get(channel)?.(event, ...args),
  });

  const { channel } = BRIDGE_CHANNEL.readDroppedFile;
  expect(await invoke(channel, "/Users/member/secret.txt")).toBe(bytes);
  expect(telemetry.metrics).toEqual([
    { name: "ipc.invoke.duration_ms", value: 40, attributes: { channel, phase: "queue" } },
    { name: "ipc.invoke.duration_ms", value: 30, attributes: { channel, phase: "work" } },
  ]);
});
