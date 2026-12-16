import { RPCLink } from "@orpc/client/message-port";
import type { RPCHandlerOptions } from "@orpc/server/message-port";
import type { WireBoundaryInput } from "@repo/wire";
import { Array as Arr, Predicate } from "effect";

export const ACT_PORT_CROSSING = {
  TEXT: "text",
  SAME_PROCESS: "same-process",
} as const;

export type ActPortCrossing = (typeof ACT_PORT_CROSSING)[keyof typeof ACT_PORT_CROSSING];

type Listener = (event: { readonly data: WireBoundaryInput }) => void;

interface InProcessPort {
  postMessage(data: WireBoundaryInput): void;
  addEventListener(type: "message" | "close", listener: Listener | (() => void)): void;
  start(): void;
  close(): void;
}

export interface InProcessChannel {
  readonly port1: MessagePort;
  readonly port2: MessagePort;
}

interface EndListeners {
  readonly message: Set<Listener>;
  readonly close: Set<() => void>;
}

function endListeners(): EndListeners {
  return { message: new Set(), close: new Set() };
}

function sayClosed(end: EndListeners): void {
  for (const listener of [...end.close]) listener();
  end.close.clear();
  end.message.clear();
}

export function inProcessChannel(): InProcessChannel {
  const ends = [endListeners(), endListeners()] as const;
  let closed = false;

  const portOf = (own: 0 | 1): InProcessPort => {
    const other = ends[own === 0 ? 1 : 0];

    return {
      postMessage: (data) => {
        if (closed) return;
        queueMicrotask(() => {
          if (closed) return;

          for (const listener of [...other.message]) listener({ data });
        });
      },
      addEventListener: (type, listener) => {
        if (closed) return;

        if (type === "message") {
          ends[own].message.add(listener);

          return;
        }

        // SAFETY: the channel's contract pairs `close` with a listener that takes no event.
        ends[own].close.add(listener as () => void);
      },
      start: () => undefined,
      close: () => {
        if (closed) return;
        closed = true;

        for (const end of ends) sayClosed(end);
      },
    };
  };

  // SAFETY: oRPC's adapters call `postMessage` and `addEventListener` for `message` and `close` on a port, and the app's root `start` and `close`, which each end answers; nothing reads the rest of a `MessagePort`.
  return {
    port1: portOf(0) as MessagePort,
    port2: portOf(1) as MessagePort,
  };
}

function sameProcessTransfer(): object[] {
  return [];
}

function isBoundaryList(value: WireBoundaryInput): value is readonly WireBoundaryInput[] {
  return Arr.isArray(value);
}

function plainOf(value: WireBoundaryInput): WireBoundaryInput {
  if (isBoundaryList(value)) return value.map(plainOf);

  if (value === null || !Predicate.isObject(value)) return value;
  const prototype: object | null = Object.getPrototypeOf(value);

  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) return value;

  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, plainOf(each)]));
}

export function sameProcessHandling<Context extends object>(): Pick<
  RPCHandlerOptions<Context>,
  "experimental_transfer" | "clientInterceptors"
> {
  return {
    experimental_transfer: sameProcessTransfer,
    clientInterceptors: [
      // SAFETY: a call's input is the contract's wire value, which its schema checks once the procedure reads it.
      ({ next, ...options }) =>
        next({ ...options, input: plainOf(options.input as WireBoundaryInput) }),
    ],
  };
}

export function sameProcessLink(port: MessagePort): RPCLink<Record<never, never>> {
  return new RPCLink({
    port,
    experimental_transfer: sameProcessTransfer,
    // SAFETY: an answer is the contract's wire value, as its procedure's schema encoded it on the host's side.
    interceptors: [async ({ next }) => plainOf((await next()) as WireBoundaryInput)],
  });
}
