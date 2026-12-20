import {
  INTEGRATION_CALL_FAILURE,
  type IntegrationProviderParams,
  type IntegrationToolsView,
} from "@repo/features/integration-view";
import { integrationConnectionOf } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollows } from "../host/live-follow.js";
import { useSignedInWorkspaceId } from "./signed-in-workspace.js";

type IntegrationServer = Pick<IntegrationProviderParams, "provider" | "connection">;

const UNANSWERED: IntegrationToolsView = { failure: INTEGRATION_CALL_FAILURE.UNANSWERED };

function serverOf(name: string): IntegrationServer | undefined {
  const provider = integrationConnectionOf(name)?.provider;

  if (provider === undefined) return undefined;

  return name === provider ? { provider } : { provider, connection: name };
}

function selectTools(
  state: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.INTEGRATION_TOOLS] {
  return state[LIVE_READ.INTEGRATION_TOOLS];
}

export interface IntegrationToolReads {
  readonly readOf: (server: string) => IntegrationToolsView | undefined;
  readonly retry: (server: string) => void;
}

export function useIntegrationTools(connected: readonly string[]): IntegrationToolReads {
  const acts = useHostActs();
  const workspaceId = useSignedInWorkspaceId();

  const names =
    workspaceId === undefined ? [] : connected.filter((name) => serverOf(name) !== undefined);

  useLiveFollows(
    names,
    (name) => {
      const server = serverOf(name);

      return server === undefined || workspaceId === undefined
        ? Promise.reject(new Error(`No integration server is named ${name}.`))
        : acts[ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW]({ ...server, workspaceId });
    },
    workspaceId,
  );
  const held = useQuery({ ...appStateQuery, select: selectTools }).data;
  const inWorkspace = workspaceId === undefined ? undefined : held?.[workspaceId];

  return {
    readOf: (server) => {
      const read = inWorkspace?.[server];

      if (read?.rows !== undefined) return read.rows;

      return read?.failed === true ? UNANSWERED : undefined;
    },
    retry: (server) => {
      const asked = serverOf(server);

      if (asked === undefined || workspaceId === undefined) return;

      void acts[ACT_KIND.INTEGRATIONS_TOOLS_RETRY]({ ...asked, workspaceId }).catch(
        (cause: unknown) => console.error("Failed to refetch the integration's tools.", cause),
      );
    },
  };
}
