import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { deliveredMessageLink, type MessageLinkOf } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";

export function useMessageLink(
  agentId: string,
  workspaceId: string | undefined,
  inFlight: ReadonlySet<string>,
): MessageLinkOf | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const step = linkWorkspaceStep(workspaceId, workspaces);

  return useMemo(
    () =>
      deliveredMessageLink(
        step === undefined
          ? undefined
          : (messageId) => linkOf({ kind: LINK_DESTINATION.MESSAGE, agentId, messageId }, step),
        inFlight,
      ),
    [agentId, step, inFlight],
  );
}
