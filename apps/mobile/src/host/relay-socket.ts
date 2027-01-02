import { LIVE_SOCKET } from "@repo/features/live-wire";
import type { OpenTerminalSocket } from "@repo/features/relay-socket";
import { openTerminalSocketOver } from "@repo/host/effect";

const NORMAL_CLOSE = 1000;

type ReactNativeWebSocket = new (
  url: string,
  protocols: string | readonly string[] | null,
  options: { readonly headers: Readonly<Record<string, string>> },
) => WebSocket;

export const RELAY_STEP = { CONNECTED: "connected", CLOSED: "closed", ERROR: "error" } as const;

export interface RelayStep {
  readonly step: (typeof RELAY_STEP)[keyof typeof RELAY_STEP];
  readonly expected: boolean;
  readonly live: boolean;
  readonly data: {
    readonly socket: number;
    readonly connect_ms?: number;
    readonly since_drop_ms?: number;
    readonly code?: number;
    readonly open_ms?: number;
  };
}

function endpointOf(address: string): string {
  const { origin, pathname } = new URL(address);

  return `${origin}${pathname}`;
}

export function relaySocketTelling(tell: (step: RelayStep) => void): OpenTerminalSocket {
  const droppedAt = new Map<string, number>();
  const standing = new Map<number, string>();
  let sockets = 0;

  return openTerminalSocketOver((url, headers) => {
    // SAFETY: the global is React Native's own `WebSocket`, which takes the headers option the DOM's declaration does not name.
    const Socket = WebSocket as ReactNativeWebSocket;
    const endpoint = endpointOf(url);
    const live = new URL(url).pathname === LIVE_SOCKET.PATH;
    const startedAt = Date.now();
    const opened = new Socket(url, null, { headers });
    const socket = ++sockets;
    let openedAt: number | undefined;

    opened.addEventListener("open", () => {
      openedAt = Date.now();
      standing.set(socket, endpoint);
      const dropped = droppedAt.get(endpoint);
      droppedAt.delete(endpoint);
      tell({
        step: RELAY_STEP.CONNECTED,
        expected: true,
        live,
        data: {
          socket,
          connect_ms: openedAt - startedAt,
          ...(dropped === undefined ? undefined : { since_drop_ms: openedAt - dropped }),
        },
      });
    });
    opened.addEventListener("error", () =>
      tell({ step: RELAY_STEP.ERROR, expected: false, live, data: { socket } }),
    );
    opened.addEventListener("close", ({ code }) => {
      const closedAt = Date.now();
      const expected = code === NORMAL_CLOSE;
      const wasLast = standing.delete(socket) && !new Set(standing.values()).has(endpoint);

      if (wasLast && !expected) droppedAt.set(endpoint, closedAt);
      tell({
        step: RELAY_STEP.CLOSED,
        expected,
        live,
        data: {
          socket,
          code,
          ...(openedAt === undefined ? undefined : { open_ms: closedAt - openedAt }),
        },
      });
    });

    return opened;
  });
}
