import { quoteRereadMs } from "@repo/features/message-card-model";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { LINKED_MESSAGE, type LinkedMessageRead, type MessageQuotes } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";

const MESSAGE_PREVIEW_QUERY = "message-preview";

function usePreview(
  linked: LinkedMessageKey,
  holder: LinkedMessageKey | undefined,
  enabled: boolean,
): LinkedMessageRead {
  const acts = useHostActs();
  const accountId = useAppState(selectAccountId);

  const { data, isLoading } = useQuery({
    queryKey: [
      MESSAGE_PREVIEW_QUERY,
      accountId,
      linked.agentId,
      linked.messageId,
      holder?.agentId,
      holder?.messageId,
    ],
    queryFn: () =>
      acts[ACT_KIND.AGENTS_MESSAGE_PREVIEW]({
        agentId: linked.agentId,
        messageId: linked.messageId,
        ...(holder === undefined
          ? undefined
          : { holderAgentId: holder.agentId, holderMessageId: holder.messageId }),
      }),
    enabled,
    retry: false,
    refetchInterval: ({ state }) =>
      holder === undefined ? false : quoteRereadMs(state.data, state.dataUpdateCount),
  });

  if (enabled && isLoading) return { state: LINKED_MESSAGE.READING };

  return enabled && data !== undefined && "preview" in data
    ? { state: LINKED_MESSAGE.SHOWN, preview: data.preview }
    : { state: LINKED_MESSAGE.REFUSED };
}

export function useLinkedMessage(
  linked: LinkedMessageKey,
  { live, holder }: MessageQuotes,
): LinkedMessageRead {
  const own = usePreview(linked, undefined, live);
  const refused = own.state === LINKED_MESSAGE.REFUSED;
  const shared = usePreview(linked, holder, holder !== undefined && refused);

  return refused ? shared : own;
}
