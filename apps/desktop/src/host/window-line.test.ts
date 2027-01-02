import { TERMINAL_PORT_CHANNEL } from "@repo/features/live-port-channels";
import { portTable } from "@repo/host/port-table";
import { expect, it, vi } from "vitest";
import { mainChannel } from "../testing/main-ports";
import type { PortOpening, WindowLineAnswers } from "../window-line";
import { type HostPort, serveWindowLine } from "./window-line";

// SAFETY: a line carries a ticket without reading it.
const TICKET = { terminalId: "terminal" } as never;

function page(answers: Partial<WindowLineAnswers> = {}) {
  const asked = mainChannel();
  const openings = mainChannel();
  const opened: HostPort[] = [];

  openings.port1.on("message", ({ data }) => {
    // SAFETY: the line under test says only this.
    const { open } = data as PortOpening;
    const { port1, port2 } = mainChannel();
    opened.push(port1);
    // SAFETY: the test channel moves its own ports.
    openings.port1.postMessage(open, [port2 as never]);
  });
  openings.port1.start();

  const line = serveWindowLine(
    { asked: asked.port2, openings: openings.port2 },
    {
      requestAppState: () => Promise.reject(new Error("unread")),
      ...answers,
    },
  );

  return {
    line,
    opened,
    host: portTable<WindowLineAnswers>(asked.port1),
    leave: () => {
      asked.port1.close();
      openings.port1.close();
    },
  };
}

it("refuses arguments the bridge's guards do not admit", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const requestAppState = vi.fn();
  const { host, leave } = page({ requestAppState });
  await host.requestAppState([]);
  // SAFETY: a page may send what the types refuse, which the guard is there for.
  await expect(host.requestAppState([1] as never)).rejects.toThrow();
  expect(requestAppState.mock.calls).toEqual([[[]]]);
  leave();
});

it("carries bytes over a port the page opened, in the order they were posted", async () => {
  const { line, opened, leave } = page();
  const heard: unknown[] = [];
  const port = line.open<string>(TERMINAL_PORT_CHANNEL, TICKET);
  port.post("one");
  port.post("two");
  await vi.waitFor(() => expect(opened).toHaveLength(1));
  opened[0]?.on("message", ({ data }) => heard.push(data));
  opened[0]?.start();
  await vi.waitFor(() => expect(heard).toEqual(["one", "two"]));
  leave();
});

it("tells each window's own watchers when that window goes, and refuses to open a port after", async () => {
  const first = page();
  const second = page();
  const gone = { first: vi.fn(), second: vi.fn(), late: vi.fn() };
  first.line.onClose(gone.first);
  second.line.onClose(gone.second);
  first.leave();
  await vi.waitFor(() => expect(gone.first).toHaveBeenCalledTimes(1));
  first.line.onClose(gone.late);
  expect(() => first.line.open(TERMINAL_PORT_CHANNEL, TICKET)).toThrow();
  expect(gone.late).toHaveBeenCalledTimes(1);
  expect(gone.second).not.toHaveBeenCalled();
  expect(first.opened).toHaveLength(0);
  second.leave();
});
