import { heldValue } from "@repo/host/held-read";
import { POOL_INDEX } from "@repo/host/pool-rows";
import { managerChatQuery, managerChatThreadQuery, useHeld } from "../live-reads.js";
import {
  threadReadOf,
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
  const read = useHeld(managerChatQuery(held && !fromDevice ? agentId : undefined));
  const threadRead = useHeld(managerChatThreadQuery(agentId, fromDevice ? undefined : thread));
  const chat = fromDevice ? pooled.chat : heldValue(read);

  const threadPage =
    threadOnDevice && thread !== undefined
      ? threadReadOf(pooledThread.chat, thread)
      : heldValue(threadRead);

  return { fromDevice, pooled, threadOnDevice, pooledThread, read, threadRead, chat, threadPage };
}
