import { selectQueuedMessageSends } from "@repo/host/app-state-reads";
import { useServiceReached } from "@repo/ui-native";

import { useCallback } from "react";
import { useAppState } from "../host/use-app-state.js";

interface SendingLine {
  readonly refused?: unknown;
}

export const clientKeyOf = (line: { readonly clientKey: string }): string => line.clientKey;

export const lineIdOf = (line: { readonly id: string }): string => line.id;

export function useQueuedSend(): (key: string) => boolean {
  const queued = useAppState(selectQueuedMessageSends);

  return useCallback((key) => queued?.some((send) => send.key === key) === true, [queued]);
}

export function useWaitingSend<Line extends SendingLine>(
  sending: readonly Line[] | undefined,
  idOf: (line: Line) => string,
): (lineId: string) => boolean {
  const reached = useServiceReached();
  const queued = useQueuedSend();

  return useCallback(
    (lineId) =>
      (!reached || queued(lineId)) &&
      sending?.some((line) => line.refused === undefined && idOf(line) === lineId) === true,
    [reached, queued, sending, idOf],
  );
}
