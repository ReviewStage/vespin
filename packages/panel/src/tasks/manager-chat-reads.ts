import { threadOlderBefore } from "@repo/features/manager-chat-thread-read";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { threadReadOf } from "@repo/host/message-chat";
import { POOL_INDEX } from "@repo/host/pool-rows";
import { useMutation } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { managerChatQuery, managerChatThreadQuery, useLiveRead } from "../live-reads.js";
import {
  type ThreadOlder,
  useMessagesFromDevice,
  usePoolThread,
  useThreadRows,
} from "./thread-rows.js";

export type ChatOlderAsk = { readonly agentId: string; readonly before: number };

export type ThreadOlderAsk = {
  readonly agentId: string;
  readonly root: string;
  readonly before: number;
};

export function useManagerChatReads(agentId: string, held: boolean, thread: string | undefined) {
  const fromDevice = useMessagesFromDevice();
  const onDevice = fromDevice && held;
  const pooled = useThreadRows<ChatOlderAsk>(POOL_INDEX.CHAT, onDevice ? agentId : undefined);
  const threadOnDevice = onDevice && thread !== undefined;
  const pooledThread = usePoolThread<ThreadOlderAsk>(agentId, threadOnDevice ? thread : undefined);

  const { held: read, retry: retryChat } = useLiveRead(
    managerChatQuery(held && !fromDevice ? agentId : undefined),
  );

  const { held: threadRead, retry: retryThread } = useLiveRead(
    managerChatThreadQuery(agentId, fromDevice ? undefined : thread),
  );

  const chat = fromDevice ? pooled.chat : heldValue(read);

  const threadPage =
    threadOnDevice && thread !== undefined
      ? pooledThread.chat && threadReadOf(pooledThread.chat, thread)
      : heldValue(threadRead);

  const liveOlder = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_OLDER));
  const liveThreadOlder = useMutation(actMutation(ACT_KIND.AGENTS_MANAGER_CHAT_THREAD_OLDER));
  const older: ThreadOlder<ChatOlderAsk> = fromDevice ? pooled.older : liveOlder;

  const threadOlder: ThreadOlder<ThreadOlderAsk> = threadOnDevice
    ? pooledThread.older
    : liveThreadOlder;

  const before = threadOlderBefore(threadPage);

  const threadOlderAsk: ThreadOlderAsk | undefined =
    thread === undefined || before === undefined ? undefined : { agentId, root: thread, before };

  return {
    fromDevice,
    pooled,
    threadOnDevice,
    pooledThread,
    read,
    retryChat,
    threadRead,
    retryThread,
    chat,
    threadPage,
    older,
    threadOlder,
    threadOlderAsk,
  };
}
