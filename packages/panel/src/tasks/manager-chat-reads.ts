import { threadOlderBefore } from "@repo/features/manager-chat-thread-read";
import { threadReadOf } from "@repo/host/message-chat";
import { POOL_INDEX } from "@repo/host/pool-rows";
import { usePoolThread, useThreadRows } from "./thread-rows.js";

export type ChatOlderAsk = { readonly agentId: string; readonly before: number };

export type ThreadOlderAsk = {
  readonly agentId: string;
  readonly root: string;
  readonly before: number;
};

export function useManagerChatReads(agentId: string, held: boolean, thread: string | undefined) {
  const pooled = useThreadRows<ChatOlderAsk>(POOL_INDEX.CHAT, held ? agentId : undefined);
  const pooledThread = usePoolThread<ThreadOlderAsk>(agentId, held ? thread : undefined);

  const threadPage =
    thread === undefined || pooledThread.chat === undefined
      ? undefined
      : threadReadOf(pooledThread.chat, thread);

  const before = threadOlderBefore(threadPage);

  const threadOlderAsk: ThreadOlderAsk | undefined =
    thread === undefined || before === undefined ? undefined : { agentId, root: thread, before };

  return {
    pooled,
    pooledThread,
    chat: pooled.chat,
    threadPage,
    older: pooled.older,
    threadOlder: pooledThread.older,
    threadOlderAsk,
  };
}
