import { useServiceReached } from "@repo/ui-native";

import { useCallback } from "react";

interface SendingLine {
  readonly refused?: unknown;
}

export const clientKeyOf = (line: { readonly clientKey: string }): string => line.clientKey;

export const lineIdOf = (line: { readonly id: string }): string => line.id;

export function useWaitingSend<Line extends SendingLine>(
  sending: readonly Line[] | undefined,
  idOf: (line: Line) => string,
): (lineId: string) => boolean {
  const reached = useServiceReached();

  return useCallback(
    (lineId) =>
      !reached &&
      sending?.some((line) => line.refused === undefined && idOf(line) === lineId) === true,
    [reached, sending, idOf],
  );
}
