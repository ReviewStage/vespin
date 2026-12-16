import type { TranscriptWriters } from "@repo/ui-native";
import { useMemo } from "react";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";

export function useTranscriptWriters({
  workspaceId,
  senders,
}: {
  readonly workspaceId: string | undefined;
  readonly senders: readonly string[];
}): TranscriptWriters {
  const memberOf = useMemberFaces(workspaceId);
  const sending = useAgentRowsOf(senders);

  return useMemo(() => {
    const faces = new Map(sending.map((agent) => [agent.id, agent.face ?? undefined]));

    return {
      faces: {
        manager: undefined,
        picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
      },
      agentFace: (agentId) => faces.get(agentId),
    };
  }, [memberOf, sending]);
}
