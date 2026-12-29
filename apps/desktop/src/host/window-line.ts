import type { BrowserLivePortTicket } from "@repo/features/browser-live-acts";
import type { TerminalPortTicket } from "@repo/features/terminal-acts";
import { BRIDGE } from "@repo/host/bridge";
import type { WindowLineMethod } from "@repo/host/bridge-channels";
import { servePortTable } from "@repo/host/port-table";
import type { WireBoundaryInput } from "@repo/wire";
import type { MessagePortMain } from "electron";
import type { PortOpening, WindowLineAnswers } from "../window-line";

export type HostPort = Pick<MessagePortMain, "postMessage" | "start" | "close"> & {
  on(
    event: "message",
    listener: (event: { readonly data: unknown; readonly ports: readonly HostPort[] }) => void,
  ): void;
  on(event: "close", listener: () => void): void;
};

export interface WindowLinePorts {
  readonly asked: HostPort;
  readonly openings: HostPort;
}

export type LivePortTicket = TerminalPortTicket | BrowserLivePortTicket;

interface OpenedPort<Outbound> {
  readonly post: (message: Outbound) => void;
  readonly onMessage: (listener: (message: WireBoundaryInput) => void) => void;
  readonly onClose: (then: () => void) => void;
  readonly close: () => void;
}

export interface WindowLine {
  readonly open: <Outbound>(channel: string, ticket: LivePortTicket) => OpenedPort<Outbound>;
  readonly onClose: (then: () => void) => void;
}

function guarded<Args extends readonly unknown[], Answer>(
  method: WindowLineMethod,
  answer: (args: Args) => Answer,
): (args: Args) => Answer {
  return (args) => {
    if (!BRIDGE[method].args(args)) throw new Error("Invalid bridge request");

    return answer(args);
  };
}

export function serveWindowLine(
  { asked, openings }: WindowLinePorts,
  answers: WindowLineAnswers,
): WindowLine {
  const opening = new Map<number, (opened: HostPort) => void>();
  const closed = new Set<() => void>();
  let gone = false;
  let lastOpened = 0;

  servePortTable<WindowLineAnswers>(asked, {
    requestAppState: guarded("requestAppState", answers.requestAppState),
    pageTaskList: guarded("pageTaskList", answers.pageTaskList),
    wantTaskListRows: guarded("wantTaskListRows", answers.wantTaskListRows),
  });

  openings.on("message", ({ data, ports: [opened] }) => {
    // SAFETY: only this app's own preload holds the far end, and it answers with the number it was given.
    const open = data as PortOpening["open"];
    const take = opening.get(open);
    opening.delete(open);

    if (opened !== undefined) take?.(opened);
  });

  openings.on("close", () => {
    gone = true;
    opening.clear();

    for (const then of closed) then();
    closed.clear();
  });
  openings.start();

  return {
    open: <Outbound>(channel: string, ticket: LivePortTicket): OpenedPort<Outbound> => {
      if (gone) throw new Error("The window's line is gone");
      const arrived = Promise.withResolvers<HostPort>();
      const onceOpen = (use: (opened: HostPort) => void) => void arrived.promise.then(use);
      lastOpened += 1;
      opening.set(lastOpened, arrived.resolve);
      onceOpen((opened) => opened.start());
      openings.postMessage({ open: lastOpened, channel, ticket } satisfies PortOpening);

      return {
        post: (message) => onceOpen((opened) => opened.postMessage(message)),
        onMessage: (listener) =>
          onceOpen((opened) =>
            // SAFETY: a port hands over a structured clone, which each port's own reader checks.
            opened.on("message", (event) => listener(event.data as WireBoundaryInput)),
          ),
        onClose: (then) => onceOpen((opened) => opened.on("close", then)),
        close: () => onceOpen((opened) => opened.close()),
      };
    },
    onClose: (then) => {
      if (gone) then();
      else closed.add(then);
    },
  };
}
