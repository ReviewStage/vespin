import { QuietWords, Spinner } from "@repo/ui";
import { ConversationGap } from "@repo/ui/conversation";
import type { ReactNode } from "react";
import { GapReadFailed } from "./transcript-read-failed.js";

const GAP_WORDS = {
  WAITING: "Earlier messages",
  READING: "Loading earlier messages",
} as const;

export function LogGap({
  at,
  onRead,
  reading,
  failed,
  failedWith,
  agentId,
}: {
  at: string;
  onRead: () => void;
  reading: boolean;
  failed: boolean;
  failedWith: unknown;
  agentId: string | undefined;
}): ReactNode {
  return (
    <ConversationGap at={at} onReach={onRead}>
      {failed ? (
        <GapReadFailed failedWith={failedWith} agentId={agentId} onRetry={onRead} />
      ) : reading ? (
        <Spinner label={GAP_WORDS.READING} />
      ) : (
        <QuietWords>{GAP_WORDS.WAITING}</QuietWords>
      )}
    </ConversationGap>
  );
}
