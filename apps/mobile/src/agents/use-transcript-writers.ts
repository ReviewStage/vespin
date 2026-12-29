import { AGENT_KIND } from "@repo/features/agent-wire";
import { shareAppState } from "@repo/host/app-state-reads";
import { type TranscriptWriters, useKept } from "@repo/ui-native";
import { useMemo } from "react";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";
import { useManagerNames } from "./use-manager-names.js";

export function useTranscriptWriters({
  workspaceId,
  senders,
}: {
  readonly workspaceId: string | undefined;
  readonly senders: readonly string[];
}): TranscriptWriters {
  const memberOf = useMemberFaces(workspaceId);
  const managerNames = useManagerNames();
  const sending = useAgentRowsOf(senders);

  const sendingShown = useKept(
    useMemo(
      () =>
        sending.map((agent) => ({
          id: agent.id,
          face: agent.face ?? undefined,
          name: agent.kind === AGENT_KIND.MANAGER ? managerNames.nameOf(agent) : undefined,
        })),
      [sending, managerNames],
    ),
    shareAppState,
  );

  return useMemo(() => {
    const shown = new Map(sendingShown.map((agent) => [agent.id, agent]));

    return {
      faces: {
        manager: undefined,
        picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
      },
      agentFace: (agentId) => shown.get(agentId)?.face,
      managerName: (agentId) => shown.get(agentId)?.name,
    };
  }, [memberOf, sendingShown]);
}
