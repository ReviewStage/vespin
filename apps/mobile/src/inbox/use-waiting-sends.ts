import { selectQueuedMessageSends } from "@repo/host/app-state-reads";
import { useServiceReached } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";

interface SendingLine {
  readonly refused?: unknown;
}

export const clientKeyOf = (line: { readonly clientKey: string }): string => line.clientKey;

export const lineIdOf = (line: { readonly id: string }): string => line.id;

export function useQueuedSend(): (key: string) => boolean {
  const { data: queued } = useQuery({ ...appStateQuery, select: selectQueuedMessageSends });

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
