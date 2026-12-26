import {
  TERMINAL_CONNECTION,
  TERMINAL_FLOW,
  TERMINAL_PORT_MESSAGE,
  type TerminalPortTicket,
  terminalPortInboundSchema,
} from "@repo/features/terminal-acts";
import type { ShellExit } from "@repo/features/terminal-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Duration, Effect, Result } from "effect";
import {
  MAC_SHELL_ACT_KIND,
  type MacRunActionShell,
  type MacShellActKind,
} from "../contract/index.js";
import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "./base.js";
import type { HostTerminalPort, TerminalPortSeam } from "./terminal-procedures.js";

const MAC_SHELL_SIGNAL = {
  TERM: "SIGTERM",
  KILL: "SIGKILL",
  HUP: "SIGHUP",
} as const;

export type MacShellSignal = (typeof MAC_SHELL_SIGNAL)[keyof typeof MAC_SHELL_SIGNAL];

export interface MacShell {
  onData(listener: (bytes: Uint8Array) => void): void;
  onExit(listener: (code: number, signal: number | undefined) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  pause(): void;
  resume(): void;
  kill(): void;
  signalGroup(signal: MacShellSignal): void;
  groupRuns(): boolean;
}

export interface MacShellActsDependencies<Sender> {
  mirror: (agentId: string) => Effect.Effect<string | undefined>;
  checkout: (agentId: string, repository: string | undefined, own: boolean) => string | undefined;
  spawn: (folder: string, cols: number, rows: number, command?: string) => MacShell | undefined;
  ports: TerminalPortSeam<Sender>;
  createId: () => string;
  sleep: (span: Duration.Duration) => Effect.Effect<void>;
}

const RUN_ACTION_STOP = {
  GRACE: Duration.seconds(5),
  POLL: Duration.millis(500),
} as const;

const RUN_ACTION_SIZE = { COLUMNS: 80, ROWS: 24 } as const;

const SCROLLBACK_BYTES = 512 * 1024;

const SCREEN_CLEARED = new TextEncoder().encode("\u001b[H\u001b[2J\u001b[3J");

function endedLine(exited: ShellExit): Uint8Array {
  const how = "code" in exited ? `status ${exited.code}` : `signal ${exited.signal}`;

  return new TextEncoder().encode(`\r\n\u001b[2m[Process exited with ${how}]\u001b[0m\r\n`);
}

interface Held {
  readonly shell: MacShell;
  readonly ticket: TerminalPortTicket;
  port: HostTerminalPort | undefined;
  unacked: number;
  paused: boolean;
  exitCode: number | undefined;
  readonly readOnly: boolean;
}

interface RunHeld extends Held {
  shell: MacShell;
  readonly actionId: string;
  title: string;
  exited: ShellExit | undefined;
  scrollback: Uint8Array[];
  scrollbackBytes: number;
  drawnBy: unknown;
}

const readInbound = readEither(terminalPortInboundSchema);

function post(held: Held, bytes: Uint8Array): void {
  if (held.port === undefined) return;
  held.port.post({ type: TERMINAL_PORT_MESSAGE.OUTPUT, data: bytes });
  held.unacked += bytes.length;

  if (held.paused || held.unacked <= TERMINAL_FLOW.PAUSE_ABOVE_BYTES) return;
  held.paused = true;
  held.shell.pause();
}

function detach(held: Held): void {
  held.port?.close();
  held.port = undefined;
  held.unacked = 0;

  if (!held.paused) return;
  held.paused = false;
  held.shell.resume();
}

function keep(held: RunHeld, bytes: Uint8Array): void {
  held.scrollback.push(bytes);
  held.scrollbackBytes += bytes.length;

  while (held.scrollbackBytes > SCROLLBACK_BYTES && held.scrollback.length > 1) {
    held.scrollbackBytes -= held.scrollback.shift()?.length ?? 0;
  }
}

function printed(held: RunHeld, bytes: Uint8Array): void {
  keep(held, bytes);
  post(held, bytes);
}

function summaryOf(held: RunHeld): MacRunActionShell {
  return {
    id: held.ticket.terminalId,
    title: held.title,
    runAction: held.actionId,
    running: held.shell.groupRuns(),
    ...(held.exited === undefined ? undefined : { exited: held.exited }),
  };
}

function heard(held: Held, message: WireBoundaryInput): void {
  const read = readInbound(unparsedWire(message));

  if (Result.isFailure(read)) return;
  const inbound = read.success;

  if (inbound.type === TERMINAL_PORT_MESSAGE.ACK) {
    held.unacked = Math.max(0, held.unacked - inbound.bytes);

    if (!held.paused || held.unacked >= TERMINAL_FLOW.RESUME_BELOW_BYTES) return;
    held.paused = false;
    held.shell.resume();

    return;
  }

  if (held.exitCode !== undefined) return;

  if (inbound.type === TERMINAL_PORT_MESSAGE.INPUT) {
    if (!held.readOnly) held.shell.write(inbound.data);
  } else held.shell.resize(inbound.cols, inbound.rows);
}

export function macShellProcedures<Sender>(
  dependencies: MacShellActsDependencies<Sender>,
): Pick<PlatformActProcedures<Sender>, MacShellActKind> {
  const { mirror, checkout, spawn, ports, createId, sleep } = dependencies;
  const macShellPort = actPortFor<Sender>();
  const windows = new Map<Sender, Map<string, Map<string, Held>>>();
  const runs = new Map<string, Map<string, RunHeld>>();
  const watched = new Set<Sender>();

  const watch = (sender: Sender) => {
    if (watched.has(sender)) return;
    watched.add(sender);
    ports.whenGone(sender, () => {
      watched.delete(sender);
      const shells = windows.get(sender);
      windows.delete(sender);

      for (const each of shells?.values() ?? []) {
        for (const held of each.values()) {
          detach(held);
          held.shell.kill();
        }
      }

      for (const actions of runs.values()) {
        for (const held of actions.values()) {
          if (held.drawnBy !== sender) continue;
          held.drawnBy = undefined;
          detach(held);
        }
      }
    });
  };

  const shellsOf = (sender: Sender) => {
    const held = windows.get(sender);

    if (held !== undefined) return held;
    const fresh = new Map<string, Map<string, Held>>();
    windows.set(sender, fresh);
    watch(sender);

    return fresh;
  };

  const runNamed = (ticket: TerminalPortTicket) =>
    [...(runs.get(ticket.agentId)?.values() ?? [])].find(
      (each) => each.ticket.terminalId === ticket.terminalId,
    );

  const named = (sender: Sender, ticket: TerminalPortTicket): Held | undefined =>
    windows.get(sender)?.get(ticket.agentId)?.get(ticket.terminalId) ?? runNamed(ticket);

  const follow = (held: RunHeld, shell: MacShell) => {
    shell.onData((bytes) => {
      if (held.shell === shell) printed(held, bytes);
    });
    shell.onExit((code, signal) => {
      if (held.shell !== shell) return;
      held.exited = signal === undefined || signal === 0 ? { code } : { signal };
      printed(held, endedLine(held.exited));
    });
  };

  const respawn = (held: RunHeld, folder: string, command: string): boolean => {
    const shell = spawn(folder, RUN_ACTION_SIZE.COLUMNS, RUN_ACTION_SIZE.ROWS, command);

    if (shell === undefined) return false;
    held.shell = shell;

    if (held.paused) shell.pause();
    held.exited = undefined;
    held.scrollback = [];
    held.scrollbackBytes = 0;
    post(held, SCREEN_CLEARED);
    follow(held, shell);

    return true;
  };

  const stopGroup = Effect.fnUntraced(function* (shell: MacShell, first: MacShellSignal) {
    if (!shell.groupRuns()) return;
    shell.signalGroup(first);

    const polls =
      Duration.toMillis(RUN_ACTION_STOP.GRACE) / Duration.toMillis(RUN_ACTION_STOP.POLL);

    for (let poll = 0; poll < polls && shell.groupRuns(); poll += 1) {
      yield* sleep(RUN_ACTION_STOP.POLL);
    }

    if (!shell.groupRuns()) return;
    shell.signalGroup(MAC_SHELL_SIGNAL.KILL);

    for (let poll = 0; poll < polls && shell.groupRuns(); poll += 1) {
      yield* sleep(RUN_ACTION_STOP.POLL);
    }
  });

  return {
    [MAC_SHELL_ACT_KIND.MAC_SHELL_MIRROR]: macShellPort[MAC_SHELL_ACT_KIND.MAC_SHELL_MIRROR].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
        const folder = yield* mirror(input.agentId);

        if (folder === undefined) return yield* Effect.fail(errors.REFUSED());

        return { folder };
      },
    ),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_OPEN]: macShellPort[MAC_SHELL_ACT_KIND.MAC_SHELL_OPEN].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
        const shell = spawn(input.folder, input.cols, input.rows);

        if (shell === undefined) return yield* Effect.fail(errors.REFUSED());
        const ticket = { agentId: input.agentId, terminalId: createId() };

        const held: Held = {
          shell,
          ticket,
          port: undefined,
          unacked: 0,
          paused: false,
          exitCode: undefined,
          readOnly: false,
        };

        const agents = shellsOf(context.actor.sender);
        const shells = agents.get(ticket.agentId) ?? new Map<string, Held>();
        agents.set(ticket.agentId, shells.set(ticket.terminalId, held));
        shell.onData((bytes) => post(held, bytes));
        shell.onExit((code) => {
          held.exitCode = code;
          held.port?.post({
            type: TERMINAL_PORT_MESSAGE.STATE,
            state: TERMINAL_CONNECTION.EXITED,
            code,
          });
        });

        return { terminalId: ticket.terminalId };
      },
    ),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_ATTACH]: macShellPort[MAC_SHELL_ACT_KIND.MAC_SHELL_ATTACH].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
        const sender = context.actor.sender;
        const held = named(sender, input);

        if (held === undefined) return yield* Effect.fail(errors.REFUSED());

        if (held.exitCode === undefined) held.shell.resize(input.cols, input.rows);
        detach(held);
        const port = ports.open(sender, held.ticket);
        port.onMessage((message) => heard(held, message));
        port.onClose(() => {
          if (held.port === port) detach(held);
        });
        held.port = port;
        port.post({ type: TERMINAL_PORT_MESSAGE.STATE, state: TERMINAL_CONNECTION.ATTACHED });

        if ("scrollback" in held) {
          // SAFETY: only a run action's held shell keeps a scrollback, so one that has it is a RunHeld.
          const run = held as RunHeld;
          watch(sender);
          run.drawnBy = sender;

          for (const bytes of run.scrollback) post(held, bytes);
        }
      },
    ),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_CLOSE]: macShellPort[MAC_SHELL_ACT_KIND.MAC_SHELL_CLOSE].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
        const sender = context.actor.sender;
        const run = runNamed(input);

        if (run !== undefined) {
          runs.get(input.agentId)?.delete(run.actionId);
          detach(run);

          return yield* stopGroup(run.shell, MAC_SHELL_SIGNAL.HUP);
        }

        const held = named(sender, input);

        if (held === undefined) return;
        windows.get(sender)?.get(input.agentId)?.delete(input.terminalId);
        detach(held);
        held.shell.kill();
      },
    ),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_RUN_ACTION]: macShellPort[
      MAC_SHELL_ACT_KIND.MAC_SHELL_RUN_ACTION
    ].effect(function* ({ input, context, errors }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      const folder = checkout(input.agentId, input.repository, input.own !== false);

      if (folder === undefined) return yield* Effect.fail(errors.REFUSED());
      const actions = runs.get(input.agentId) ?? new Map<string, RunHeld>();
      const standing = actions.get(input.actionId);

      if (standing?.shell.groupRuns()) {
        return { terminal: summaryOf(standing) };
      }

      if (standing !== undefined) {
        standing.title = input.title;

        if (!respawn(standing, folder, input.command)) return yield* Effect.fail(errors.REFUSED());

        return { terminal: summaryOf(standing) };
      }

      const shell = spawn(folder, RUN_ACTION_SIZE.COLUMNS, RUN_ACTION_SIZE.ROWS, input.command);

      if (shell === undefined) return yield* Effect.fail(errors.REFUSED());

      const held: RunHeld = {
        shell,
        ticket: { agentId: input.agentId, terminalId: createId() },
        port: undefined,
        unacked: 0,
        paused: false,
        exitCode: undefined,
        readOnly: true,
        actionId: input.actionId,
        title: input.title,
        exited: undefined,
        scrollback: [],
        scrollbackBytes: 0,
        drawnBy: undefined,
      };

      runs.set(input.agentId, actions.set(input.actionId, held));
      follow(held, shell);

      return { terminal: summaryOf(held) };
    }),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_STOP_ACTION]: macShellPort[
      MAC_SHELL_ACT_KIND.MAC_SHELL_STOP_ACTION
    ].effect(function* ({ input, context, errors }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
      const held = runs.get(input.agentId)?.get(input.actionId);

      if (held === undefined) return yield* Effect.fail(errors.REFUSED());
      yield* stopGroup(held.shell, MAC_SHELL_SIGNAL.TERM);
    }),
    [MAC_SHELL_ACT_KIND.MAC_SHELL_ACTIONS]: macShellPort[
      MAC_SHELL_ACT_KIND.MAC_SHELL_ACTIONS
    ].effect(function* ({ input, context, errors }) {
      yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

      return { terminals: [...(runs.get(input.agentId)?.values() ?? [])].map(summaryOf) };
    }),
  };
}
