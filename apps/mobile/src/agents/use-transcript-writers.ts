import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TranscriptWriters } from "@repo/ui-native";
import { useMemo } from "react";
import { useMemberFaces } from "../member-pictures.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";

const READER_WORDS = "You";

export function useTranscriptWriters({
  name,
  harness,
  face,
  readerId,
  workspaceId,
  senders,
}: {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly senders: readonly string[];
}): TranscriptWriters {
  const memberOf = useMemberFaces(workspaceId);
  const sending = useAgentRowsOf(senders);
  const readerName = readerId === undefined ? undefined : memberOf(readerId)?.name;

  return useMemo(() => {
    const faces = new Map(sending.map((agent) => [agent.id, agent.face ?? undefined]));

    return {
      agent: { name, harness, face },
      reader: { name: readerName ?? READER_WORDS, userId: readerId },
      faces: {
        manager: face,
        picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
      },
      agentFace: (agentId) => faces.get(agentId),
    };
  }, [name, harness, face, readerName, readerId, memberOf, sending]);
}
