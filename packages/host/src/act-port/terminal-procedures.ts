import {
  TERMINAL_PORT_MESSAGE,
  type TerminalPortOutbound,
  type TerminalPortTicket,
  terminalPortInboundSchema,
} from "@repo/features/terminal-acts";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import { TERMINAL_ACT_KIND, type TerminalActKind } from "../contract/index.js";
import type { HostOperator } from "../host-operator.js";
import { actPortFor, type PlatformActProcedures, refuseUnlessPanel } from "./base.js";

export interface HostTerminalPort {
  post(message: TerminalPortOutbound): void;
  onMessage(listener: (message: WireBoundaryInput) => void): void;
  onClose(then: () => void): void;
  close(): void;
}

export interface TerminalPortSeam<Sender> {
  open(sender: Sender, ticket: TerminalPortTicket): HostTerminalPort;
  whenGone(sender: Sender, then: () => void): void;
}

export interface TerminalActsDependencies<Sender> {
  host: Pick<
    HostOperator,
    | "terminalList"
    | "terminalCreate"
    | "terminalRename"
    | "terminalKill"
    | "terminalResume"
    | "terminalConnect"
    | "terminalInput"
    | "terminalResize"
    | "terminalAck"
    | "terminalDisconnect"
    | "onTerminalOutput"
    | "onTerminalState"
  >;
  ports: TerminalPortSeam<Sender>;
  createId: () => string;
  fork: (effect: Effect.Effect<void>) => void;
}

const readInbound = readEither(terminalPortInboundSchema);

function answeredOr<Answer, E>(
  answer: Effect.Effect<Answer | undefined>,
  refused: () => E,
): Effect.Effect<Answer, E> {
  return Effect.flatMap(answer, (value) =>
    value === undefined ? Effect.fail(refused()) : Effect.succeed(value),
  );
}

type ShellReadKind =
  | typeof TERMINAL_ACT_KIND.TERMINAL_LIST
  | typeof TERMINAL_ACT_KIND.TERMINAL_RESUME;

export function shellReadProcedures<Sender>(
  host: Pick<HostOperator, "terminalList" | "terminalResume">,
): Pick<PlatformActProcedures<Sender>, ShellReadKind> {
  const terminalPort = actPortFor<Sender>();

  return {
    [TERMINAL_ACT_KIND.TERMINAL_LIST]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_LIST].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

        return yield* answeredOr(host.terminalList(input), () => errors.REFUSED());
      },
    ),
    [TERMINAL_ACT_KIND.TERMINAL_RESUME]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_RESUME].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

        return yield* answeredOr(host.terminalResume(input), () => errors.REFUSED());
      },
    ),
  };
}

export function terminalProcedures<Sender>(
  dependencies: TerminalActsDependencies<Sender>,
): Pick<PlatformActProcedures<Sender>, TerminalActKind> {
  const { host, ports, createId, fork } = dependencies;
  const terminalPort = actPortFor<Sender>();
  const panels = new Map<Sender, Map<string, HostTerminalPort>>();
  const byConnection = new Map<string, HostTerminalPort>();

  host.onTerminalOutput(({ connectionId, data }) => {
    byConnection.get(connectionId)?.post({ type: TERMINAL_PORT_MESSAGE.OUTPUT, data });
  });
  host.onTerminalState(({ connectionId, state, code }) => {
    byConnection.get(connectionId)?.post({
      type: TERMINAL_PORT_MESSAGE.STATE,
      state,
      ...(code === undefined ? undefined : { code }),
    });
  });

  const release = (connectionId: string) =>
    Effect.suspend(() => {
      byConnection.get(connectionId)?.close();
      byConnection.delete(connectionId);

      return host.terminalDisconnect({ connectionId });
    });

  const heard = (connectionId: string, message: WireBoundaryInput): Effect.Effect<void> => {
    const read = readInbound(unparsedWire(message));

    if (Result.isFailure(read)) return Effect.void;
    const inbound = read.success;

    if (inbound.type === TERMINAL_PORT_MESSAGE.INPUT) {
      return host.terminalInput({ connectionId, data: inbound.data });
    }

    if (inbound.type === TERMINAL_PORT_MESSAGE.RESIZE) {
      return host.terminalResize({ connectionId, cols: inbound.cols, rows: inbound.rows });
    }

    return host.terminalAck({ connectionId, bytes: inbound.bytes });
  };

  const attachedOf = (sender: Sender) => {
    const held = panels.get(sender);

    if (held !== undefined) return held;
    const fresh = new Map<string, HostTerminalPort>();
    panels.set(sender, fresh);
    ports.whenGone(sender, () => {
      panels.delete(sender);
      fork(Effect.forEach([...fresh.keys()], release, { discard: true }));
    });

    return fresh;
  };

  return {
    ...shellReadProcedures<Sender>(host),
    [TERMINAL_ACT_KIND.TERMINAL_CREATE]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_CREATE].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

        return yield* answeredOr(host.terminalCreate(input), () => errors.REFUSED());
      },
    ),
    [TERMINAL_ACT_KIND.TERMINAL_RENAME]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_RENAME].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

        return yield* answeredOr(host.terminalRename(input), () => errors.REFUSED());
      },
    ),
    [TERMINAL_ACT_KIND.TERMINAL_KILL]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_KILL].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());

        return yield* answeredOr(host.terminalKill(input), () => errors.REFUSED());
      },
    ),
    [TERMINAL_ACT_KIND.TERMINAL_ATTACH]: terminalPort[TERMINAL_ACT_KIND.TERMINAL_ATTACH].effect(
      function* ({ input, context, errors }) {
        yield* refuseUnlessPanel(context.actor, () => errors.REFUSED());
        const held = attachedOf(context.actor.sender);
        const connectionId = createId();

        const port = ports.open(context.actor.sender, {
          agentId: input.agentId,
          terminalId: input.terminalId,
        });

        held.set(connectionId, port);
        byConnection.set(connectionId, port);
        port.onMessage((message) => fork(heard(connectionId, message)));
        port.onClose(() => {
          if (!held.delete(connectionId)) return;
          fork(release(connectionId));
        });
        const taken = yield* host.terminalConnect({ connectionId, ...input });

        if (taken) return;
        held.delete(connectionId);
        yield* release(connectionId);

        return yield* Effect.fail(errors.REFUSED());
      },
    ),
  };
}
