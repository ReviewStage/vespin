import { QuietWords, Spinner } from "@repo/ui";
import { ConversationGap } from "@repo/ui/conversation";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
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
}: {
  at: string;
  onRead: () => void;
  reading: boolean;
  failed: boolean;
}): ReactNode {
  return (
    <ConversationGap at={at} onReach={onRead}>
      {failed ? (
        <GapReadFailed onRetry={onRead} />
      ) : reading ? (
        <Spinner label={GAP_WORDS.READING} />
      ) : (
        <QuietWords>
          <ReplayUnmask>{GAP_WORDS.WAITING}</ReplayUnmask>
        </QuietWords>
      )}
    </ConversationGap>
  );
}
