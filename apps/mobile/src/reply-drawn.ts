import type { InboxItem } from "@repo/features/inbox-wire";
import type { AppManagerChat, AppTranscript } from "@repo/host/app-state";
import { useMemo } from "react";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import {
  agentSendPlace,
  type SendTold,
  useAgentSendPhases,
  useReplyPhases,
} from "./send-phases.js";

export function useSendTold(): SendTold {
  const count = useHostCount();

  return useMemo(() => ({ count, build: APP_BUILD }), [count]);
}

export function useReplyDrawnCount(item: Pick<InboxItem, "id" | "thread">): void {
  useReplyPhases(useSendTold(), item);
}

export function useAgentSendDrawnCount(
  agentId: string,
  thread: string | undefined,
  page: AppManagerChat | AppTranscript | undefined,
): void {
  useAgentSendPhases(useSendTold(), agentSendPlace(agentId, thread), page);
}
