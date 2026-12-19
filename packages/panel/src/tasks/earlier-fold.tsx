import { moreRepliesWords } from "@repo/features/inbox-feed-model";
import { INBOX_EARLIER_WORDS } from "@repo/features/inbox-list-model";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ErrorState, MoreRepliesRow } from "@repo/ui";
import type { ReactNode } from "react";
import { unreadShown } from "../failure-report.js";

export function EarlierFold({
  count,
  onOpen,
  busy = false,
  failed = false,
}: {
  count: number;
  onOpen: () => void;
  busy?: boolean | undefined;
  failed?: boolean | undefined;
}): ReactNode {
  if (count <= 0) return null;

  if (failed) {
    return (
      <div className="ps-channel-text">
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.INBOX_READ)}
          onRetry={onOpen}
          title={INBOX_EARLIER_WORDS.EARLIER_NOT_READ}
        />
      </div>
    );
  }

  return (
    <MoreRepliesRow
      words={moreRepliesWords(count)}
      onOpen={onOpen}
      busy={busy}
      busyLabel={INBOX_EARLIER_WORDS.READING_EARLIER}
    />
  );
}
