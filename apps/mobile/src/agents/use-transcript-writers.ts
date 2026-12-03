import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TranscriptWriters } from "@repo/ui-native";
import { useMemo } from "react";
import { useMemberFaces } from "../member-pictures.js";

const READER_WORDS = "You";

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
