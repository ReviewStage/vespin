import {
  INTEGRATION_CALL_FAILURE,
  type IntegrationToolsView,
} from "@repo/features/integration-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { integrationToolsQuery, useLiveReads } from "@repo/host/react";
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

  const reads = useLiveReads(
    connected.map((name) => integrationToolsQuery(workspaceId, name, options)),
  );

  const at = (server: string) => reads[connected.indexOf(server)];

  return {
    readOf: (server) => {
      const held = at(server)?.held;

      if (held === undefined) return undefined;

      return held.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : heldValue(held);
    },
    retry: (server) => void at(server)?.retry(),
  };
}
