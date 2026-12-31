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

export interface ThreadsLine {
  readonly opens: InboxItem;
  readonly words: string;
  readonly waiting: number;
}

export function threadsLine(threads: AgentThreads): ThreadsLine | undefined {
  const next = threads.waiting[0];
  const latest = threads.posted[0];

  if (latest === undefined) return undefined;

  return next === undefined
    ? { opens: latest, words: threadsWords(threads.posted.length), waiting: 0 }
    : { opens: next, words: TAB_WORDS.INBOX, waiting: threads.waiting.length };
}

export const ThreadsDock = memo(function ThreadsDock({
  threads,
}: {
  threads: AgentThreads | undefined;
}): ReactNode {
  const line = threads === undefined ? undefined : threadsLine(threads);

  if (threads === undefined || line === undefined) return null;

  return (
    <div className={`agent-threads-dock ${COMPOSER_DOCK_CLASS}`}>
      <List label={TAB_WORDS.INBOX} variant={LIST_VARIANT.CARD} fingerTall>
        <ListRow
          leading={<InboxIcon aria-hidden="true" />}
          title={line.words}
          muted={line.waiting === 0}
          meta={line.waiting === 0 ? undefined : <WaitingCount count={line.waiting} />}
          onPress={() => threads.onOpen(line.opens)}
        />
      </List>
    </div>
  );
});
