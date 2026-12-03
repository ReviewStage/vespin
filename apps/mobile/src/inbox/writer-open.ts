import { iosAgentRoute, iosAppRouteOf } from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useOnOwnTab } from "../tab-route.js";

interface PressedWriter {
  readonly agent: boolean;
  readonly userId?: string | undefined;
}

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
