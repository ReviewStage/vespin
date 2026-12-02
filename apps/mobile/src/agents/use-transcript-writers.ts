// use-transcript-writers.ts -- who an agent's own page names its messages by: the agent, the reader, and the pictures of the workspace's members.

import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TranscriptWriters } from "@repo/ui-native";
import { useMemo } from "react";
import { useMemberFaces } from "../member-pictures.js";

/** What the app calls the reader's own lines by where it holds no name of theirs. */
const READER_WORDS = "You";

/**
 * The writers an agent's page heads its flat messages with (`AgentTranscript`'s
 * `writers`): the agent by its name and its tile's harness or a Manager's
 * face, the reader by their name and picture as the workspace's members
 * name them, and every other member's picture.
 */
export function useTranscriptWriters({
  name,
  harness,
  face,
  readerId,
  workspaceId,
}: {
  readonly name: string;
  readonly harness: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
}): TranscriptWriters {
  const memberOf = useMemberFaces(workspaceId);
  const readerName = readerId === undefined ? undefined : memberOf(readerId)?.name;

  return useMemo(
    () => ({
      agent: { name, harness, face },
      reader: { name: readerName ?? READER_WORDS, userId: readerId },
      faces: {
        manager: face,
        picture: (userId) => (userId === undefined ? undefined : memberOf(userId)?.picture),
      },
    }),
    [name, harness, face, readerName, readerId, memberOf],
  );
}
