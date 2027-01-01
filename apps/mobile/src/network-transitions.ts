import {
  PRODUCT_EVENT,
  PRODUCT_NETWORK_TRANSITION,
  PRODUCT_NETWORK_TYPE,
  type ProductEvent,
  type ProductEventPropertiesFor,
  type ProductNetworkType,
  productElapsedSeconds,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import type { NetworkContext } from "./network-context.js";

export const RECONNECT_CAP_MS = 60_000;

type Transition = ProductEventPropertiesFor<typeof PRODUCT_EVENT.NETWORK_TRANSITION>;

const RECONNECTED = "reconnected";

export interface NetworkCrumb {
  readonly category: "network";
  readonly level: "info" | "warning";
  readonly message: Transition["network_transition"] | typeof RECONNECTED;
  readonly data: Partial<Transition>;
}

interface NetworkTransitionTelemetry {
  readonly keep: (crumb: NetworkCrumb) => void;
  readonly capture: (event: ProductEvent) => void;
  readonly build: Pick<Transition, "app_build"> | undefined;
}

interface Reconnecting {
  readonly at: number;
  readonly onlineAt: number;
  readonly transition: Transition;
  readonly cap: ReturnType<typeof setTimeout>;
}

function transitionKind(from: ProductNetworkType, to: ProductNetworkType) {
  if (to === PRODUCT_NETWORK_TYPE.NONE) return PRODUCT_NETWORK_TRANSITION.OFFLINE;

  return from === PRODUCT_NETWORK_TYPE.NONE
    ? PRODUCT_NETWORK_TRANSITION.ONLINE
    : PRODUCT_NETWORK_TRANSITION.SWITCH;
}

export function networkTransitions({ keep, capture, build }: NetworkTransitionTelemetry) {
  let known: ProductNetworkType | undefined;
  let offlineAt: number | undefined;
  let front = true;
  let reconnecting: Reconnecting | undefined;

  const count = (at: number, transition: Transition) =>
    capture({
      name: PRODUCT_EVENT.NETWORK_TRANSITION,
      at,
      properties: { ...transition, ...build },
    });

  const settle = (reconnect?: Pick<Transition, "online_reconnect_ms">) => {
    if (reconnecting === undefined) return;
    const { at, transition, cap } = reconnecting;
    reconnecting = undefined;
    clearTimeout(cap);
    count(at, { ...transition, ...reconnect });
  };

  return {
    moved: ({ network_type: to }: NetworkContext) => {
      if (to === null || to === PRODUCT_NETWORK_TYPE.UNKNOWN || to === known) return;
      const from = known;
      const wentOfflineAt = offlineAt;
      const now = performance.now();
      known = to;
      offlineAt = to === PRODUCT_NETWORK_TYPE.NONE && front ? now : undefined;

      if (from === undefined) return;
      const kind = transitionKind(from, to);

      const transition: Transition = {
        network_transition: kind,
        network_from: from,
        network_to: to,
        ...(wentOfflineAt === undefined
          ? undefined
          : { offline_seconds: productElapsedSeconds(now - wentOfflineAt) }),
      };

      keep({
        category: "network",
        level: kind === PRODUCT_NETWORK_TRANSITION.OFFLINE ? "warning" : "info",
        message: kind,
        data: transition,
      });

      if (kind === PRODUCT_NETWORK_TRANSITION.OFFLINE) settle();
      const at = Date.now();

      if (kind === PRODUCT_NETWORK_TRANSITION.ONLINE && front) {
        reconnecting = {
          at,
          onlineAt: now,
          transition,
          cap: setTimeout(settle, RECONNECT_CAP_MS),
        };
      } else count(at, transition);
    },
    reconnected: () => {
      if (reconnecting === undefined) return;

      const reconnect = {
        online_reconnect_ms: productLoadMilliseconds(performance.now() - reconnecting.onlineAt),
      };

      keep({ category: "network", level: "info", message: RECONNECTED, data: reconnect });
      settle(reconnect);
    },
    follow: (
      onAppActiveChanged: (listener: (active: boolean) => void) => () => void,
    ): (() => void) => {
      const stop = onAppActiveChanged((active) => {
        front = active;

        if (active) return;
        offlineAt = undefined;
        settle();
      });

      return () => {
        stop();
        settle();
        known = undefined;
        offlineAt = undefined;
      };
    },
  };
}
