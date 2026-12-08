import { threadsWords } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIST_VARIANT, List, ListRow } from "@repo/ui";
import { InboxIcon } from "@repo/ui/icons";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { memo, type ReactNode } from "react";
import { WaitingCount } from "../desktop/task-row-parts.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";

export interface AgentThreads {
  readonly waiting: readonly InboxItem[];
  readonly posted: readonly InboxItem[];
  readonly onOpen: (item: InboxItem) => void;
}

export const ThreadsDock = memo(function ThreadsDock({
  threads,
}: {
  threads: AgentThreads | undefined;
}): ReactNode {
  const next = threads?.waiting[0];
  const latest = threads?.posted[0];

  if (threads === undefined || latest === undefined) return null;

  const row =
    next === undefined ? (
      <ListRow
        leading={<InboxIcon aria-hidden="true" />}
        title={threadsWords(threads.posted.length)}
        muted
        onPress={() => threads.onOpen(latest)}
      />
    ) : (
      <ListRow
        leading={<InboxIcon aria-hidden="true" />}
        title={TAB_WORDS.INBOX}
        meta={<WaitingCount count={threads.waiting.length} />}
        onPress={() => threads.onOpen(next)}
      />
    );

  return (
    <div className={`agent-threads-dock ${COMPOSER_DOCK_CLASS}`}>
      <List label={TAB_WORDS.INBOX} variant={LIST_VARIANT.CARD} fingerTall>
        {row}
      </List>
    </div>
  );
});
