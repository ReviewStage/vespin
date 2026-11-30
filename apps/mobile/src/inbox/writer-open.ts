// writer-open.ts -- what a press on a message's writer opens, wherever a thread's messages are drawn: the agent's page for the agent's, a member's page for a member's, as a press on the panel's writer opens theirs.

import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useOnOwnTab } from "../tab-route.js";

/** A message's writer as a press on it reads it: the agent, or a member by their account; one no account names opens nothing. */
interface PressedWriter {
  readonly agent: boolean;
  readonly userId?: string | undefined;
}

/**
 * The press on a message's writer, on the tab's own stack: the agent
 * `agentId` names for one the agent wrote, else the member's page; none for
 * a member no account names, as the Inbox's thread page and the feed's
 * cards both press it.
 */
export function useWriterOpen(): (
  agentId: string,
  writer: PressedWriter,
) => (() => void) | undefined {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();

  return useCallback(
    (agentId, writer) => {
      const { userId } = writer;

      if (writer.agent) return () => router.push(onOwnTab(iosAgentRoute(agentId)));

      if (userId === undefined) return undefined;

      return () => router.push(onOwnTab(iosAppRouteOf({ kind: LINK_DESTINATION.PERSON, userId })));
    },
    [router, onOwnTab],
  );
}
