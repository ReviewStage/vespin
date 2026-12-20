import { shareAppState } from "@repo/host/app-state-reads";
import { type TranscriptWriters, useKept } from "@repo/ui-native";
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

  const sendingFaces = useKept(
    useMemo(
      () => sending.map((agent) => ({ id: agent.id, face: agent.face ?? undefined })),
      [sending],
    ),
    shareAppState,
  );

  return useMemo(() => {
    const faces = new Map(sendingFaces.map(({ id, face }) => [id, face]));

    return {
      faces: {
        manager: undefined,
        picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
      },
      agentFace: (agentId) => faces.get(agentId),
    };
  }, [memberOf, sendingFaces]);
}
