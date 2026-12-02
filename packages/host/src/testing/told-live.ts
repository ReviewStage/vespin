import type { LiveRead } from "@repo/features/live-wire";
import { GATEWAY_EVENT } from "@repo/gateway";
import { isRecord, type WireValue } from "@repo/wire";

export function tellingsOf(
  events: readonly { readonly kind: string; readonly payload: WireValue }[],
  read: LiveRead,
): WireValue[] {
  return events.flatMap(({ kind, payload }) =>
    kind === GATEWAY_EVENT.LIVE_READ_CHANGED &&
    isRecord(payload) &&
    payload.read === read &&
    payload.held !== undefined
      ? [payload.held]
      : [],
  );
}
