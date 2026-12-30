import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import { deliveredMessageLink, type MessageLinkOf } from "@repo/ui-native";

import { useMemo } from "react";
import { useWorkspaces } from "../host/use-app-state.js";

export function useMessageLink(
  agentId: string,
  workspaceId: string | undefined,
  inFlight: ReadonlySet<string>,
): MessageLinkOf | undefined {
  const workspaces = useWorkspaces();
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
