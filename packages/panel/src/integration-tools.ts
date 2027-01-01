import {
  INTEGRATION_CALL_FAILURE,
  type IntegrationToolsView,
  integrationServerOf,
} from "@repo/features/integration-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { integrationToolsQuery, useReadAgain, useReads } from "@repo/host/react";
import { useCallback } from "react";
import { useCurrentWorkspaceId } from "./current-workspace.js";

export type IntegrationToolsReads = Readonly<Record<string, IntegrationToolsView>>;

const UNANSWERED: IntegrationToolsView = { failure: INTEGRATION_CALL_FAILURE.UNANSWERED };

export interface IntegrationToolReads {
  readonly reads: IntegrationToolsReads;
  readonly retry: (server: string) => void;
}

export function useIntegrationTools(connected: readonly string[]): IntegrationToolsReads {
  return useIntegrationToolReads(connected).reads;
}

export function useIntegrationToolReads(connected: readonly string[]): IntegrationToolReads {
  const names = connected.filter((name) => integrationServerOf(name) !== undefined);
  const workspaceId = useCurrentWorkspaceId();

  const readAgain = useReadAgain();
  const helds = useReads(names.map((name) => integrationToolsQuery(workspaceId, name)));

  const reads = Object.fromEntries(
    names.flatMap((name, at): [string, IntegrationToolsView][] => {
      const held = helds[at];

      if (held === undefined) return [];

      if (held.standing === HELD_STANDING.NEVER_FAILED) return [[name, UNANSWERED]];
      const read = heldValue(held);

      return read === undefined ? [] : [[name, read]];
    }),
  );

  const retry = useCallback(
    (name: string) =>
      void readAgain(integrationToolsQuery(workspaceId, name)).catch(() => undefined),
    [readAgain, workspaceId],
  );

  return { reads, retry };
}
