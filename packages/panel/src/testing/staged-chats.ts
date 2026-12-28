import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import type { AppHostRead, AppStateSnapshot } from "@repo/host/app-state";
import {
  type StagedChats,
  type StagedThreads,
  withStagedChats,
  withStagedReaderThreads,
  withStagedThreads,
} from "@repo/host/fixture-chats";
import { stateWith } from "./app-state.js";

type ChatReads = Pick<AppStateSnapshot, typeof LIVE_READ.POOL_ROWS | typeof LIVE_READ.POOL_THREAD>;

export function stagedChatReads(
  {
    chats = {},
    threads = {},
    readerThreads = {},
    items = [],
  }: {
    readonly chats?: StagedChats;
    readonly threads?: Readonly<Record<string, StagedThreads>>;
    readonly readerThreads?: Readonly<Record<string, AppHostRead<ManagerThreadsPageView>>>;
    readonly items?: readonly InboxItem[];
  },
  over: AppStateSnapshot = stateWith({}, {}),
): ChatReads {
  const chatted = withStagedChats(over, chats, items);

  const threaded = Object.entries(threads).reduce(
    (state, [agentId, read]) => withStagedThreads(state, agentId, read, items),
    chatted,
  );

  const laid = Object.entries(readerThreads).reduce(
    (state, [readerId, read]) => withStagedReaderThreads(state, readerId, read, items),
    threaded,
  );

  return {
    [LIVE_READ.POOL_ROWS]: laid[LIVE_READ.POOL_ROWS],
    [LIVE_READ.POOL_THREAD]: laid[LIVE_READ.POOL_THREAD],
  };
}
