/**
 * log-gap.tsx -- where messages not read stand between those a log holds: read a page at a time as the reader scrolls to it, never as the log opens, so no row drawn moves, with Retry where a read did not answer.
 */

import { QuietWords, Spinner } from "@repo/ui";
import { ConversationGap } from "@repo/ui/conversation";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { GapReadFailed } from "./transcript-read-failed.js";

/** What a gap says while it waits for the reader, and while its messages are read. */
const GAP_WORDS = {
  WAITING: "Earlier messages",
  READING: "Reading earlier messages",
} as const;

/** A gap of a log, read below `at` as the reader reaches it (`onRead`), saying so while `reading`, and Retry where the read `failed`. */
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
