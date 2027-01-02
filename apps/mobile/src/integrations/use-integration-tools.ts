import {
  INTEGRATION_CALL_FAILURE,
  type IntegrationToolsView,
} from "@repo/features/integration-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { integrationToolsQuery, useReadAgain, useReads } from "@repo/host/react";
import { useSignedInWorkspaceId } from "./signed-in-workspace.js";

const UNANSWERED: IntegrationToolsView = { failure: INTEGRATION_CALL_FAILURE.UNANSWERED };

export interface IntegrationToolReads {
  readonly readOf: (server: string) => IntegrationToolsView | undefined;
  readonly retry: (server: string) => void;
}

export function useIntegrationTools(
  connected: readonly string[],
  options?: { readonly rests?: true },
): IntegrationToolReads {
  const workspaceId = useSignedInWorkspaceId();

  const readAgain = useReadAgain();
  const queries = connected.map((name) => integrationToolsQuery(workspaceId, name, options));
  const reads = useReads(queries);

  return {
    readOf: (server) => {
      const held = reads[connected.indexOf(server)];

      if (held === undefined) return undefined;

      return held.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : heldValue(held);
    },
    retry: (server) => {
      const query = queries[connected.indexOf(server)];

      if (query !== undefined) readAgain(query).catch(() => undefined);
    },
  };
}
