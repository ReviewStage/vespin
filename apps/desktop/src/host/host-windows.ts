import { randomUUID } from "node:crypto";
import { NO_TASK_LIST } from "@repo/features/tasks-view";
import type { ActPortHandler, ActSender, WindowPushes } from "@repo/host/act-port";
import { type AppStateRead, type AppStateSnapshot, withoutPanelReads } from "@repo/host/app-state";
import type { AppStateStore } from "@repo/host/client";
import type { ActPortClient, PushEvent } from "@repo/host/contract";
import { PUSH } from "@repo/host/contract";
import { actPortClient } from "@repo/host/port-table";
import type { Context } from "effect";
import type { HostWindowFacts } from "./host-contract";
import {
  type HostPort,
  type LivePortTicket,
  serveWindowLine,
  type WindowLine,
  type WindowLinePorts,
} from "./window-line";

export interface HostWindow {
  readonly id: number;
  readonly panel: boolean;
  readonly reporter: string;
  fullScreen: boolean;
  line: WindowLine | undefined;
  platform: ActPortClient | undefined;
}

interface WindowPorts extends WindowLinePorts {
  readonly acts: HostPort;
  readonly platform: HostPort;
}

interface HostWindowsDependencies {
  readonly state: AppStateStore;
  readonly pushes: WindowPushes<HostWindow>;
  readonly bootstrapped: () => Promise<void>;
  readonly acts: ActPortHandler<HostWindow>;
  readonly services: Context.Context<never>;
}

const MORE_PAGES = { taskListMore: true } as const;

export class HostWindows {
  readonly #dependencies: HostWindowsDependencies;
  readonly #windows = new Map<number, HostWindow>();

  constructor(dependencies: HostWindowsDependencies) {
    this.#dependencies = dependencies;
  }

  connect(facts: HostWindowFacts, ports: WindowPorts): void {
    const { pushes, acts, services } = this.#dependencies;

    const window = this.#windows.get(facts.id) ?? {
      id: facts.id,
      panel: facts.panel,
      reporter: randomUUID(),
      fullScreen: facts.fullScreen,
      line: undefined,
      platform: undefined,
    };

    this.#windows.set(facts.id, window);
    this.moved(facts);
    window.line = serveWindowLine(ports, {
      requestAppState: () => this.#read(window),
      pageTaskList: ([ask]) => pushes.askPage(window, ask),
      wantTaskListRows: ([ask, wanted]) => pushes.wantRows(window, ask, wanted),
    });
    window.platform = actPortClient(ports.platform);
    ports.acts.on("close", () => ports.platform.close());
    acts.upgrade(ports.acts, {
      context: () => ({
        actor: { sender: window, panel: window.panel },
        trusted: true,
        "effect/context": services,
      }),
    });
    ports.acts.start();
  }

  moved({ id, fullScreen, held }: Pick<HostWindowFacts, "id"> & Partial<HostWindowFacts>): void {
    const window = this.#windows.get(id);

    if (window === undefined) return;

    if (held !== undefined) this.#dependencies.pushes.holdState(window, held);

    if (fullScreen === undefined || fullScreen === window.fullScreen) return;
    window.fullScreen = fullScreen;
    this.#publishTo(window);
  }

  gone(id: number): void {
    const window = this.#windows.get(id);

    if (window === undefined) return;
    this.#windows.delete(id);
    this.#dependencies.pushes.holdState(window, false);
  }

  push(id: number, event: PushEvent): void {
    const window = this.#windows.get(id);

    if (window === undefined || event.push === PUSH.APP_STATE) return;
    this.#dependencies.pushes.push(window, event.push, event.payload);
  }

  reporterOf({ sender }: ActSender): string | undefined {
    return [...this.#windows.values()].find((window) => window === sender)?.reporter;
  }

  publish(): void {
    for (const window of this.#windows.values()) this.#publishTo(window);
  }

  #publishTo(window: HostWindow): void {
    this.#dependencies.pushes.pushState(window, this.#document(window), this.#taskList(window));
  }

  #document(window: HostWindow): AppStateSnapshot {
    const document = {
      ...this.#dependencies.state.snapshot(),
      window: { fullScreen: window.fullScreen },
    };

    return window.panel ? document : withoutPanelReads(document);
  }

  #taskList(window: HostWindow) {
    return window.panel ? this.#dependencies.state.taskList() : NO_TASK_LIST;
  }

  async #read(window: HostWindow): Promise<AppStateRead> {
    await this.#dependencies.bootstrapped();
    const document = this.#document(window);
    const shown = this.#dependencies.pushes.readWhole(window, document, this.#taskList(window));

    return {
      ...document,
      taskList: shown.parts,
      ...(shown.more ? MORE_PAGES : undefined),
      ...(shown.answered > 0 ? { taskListAnswered: shown.answered } : undefined),
    };
  }
}

export function windowPorts<Ticket extends LivePortTicket, Outbound>(channel: string) {
  return {
    open: (window: HostWindow, ticket: Ticket) => {
      if (window.line === undefined) throw new Error("The window's line is gone");

      return window.line.open<Outbound>(channel, ticket);
    },
    whenGone: (window: HostWindow, then: () => void) => {
      if (window.line === undefined) then();
      else window.line.onClose(then);
    },
  };
}
