import { signedInAccountId } from "@repo/credentials/snapshot";
import { editHistoryRead } from "@repo/features/manager-chat-view";
import { ACT_KIND } from "@repo/host/acts";
import { type EditedMessage, EditHistorySheet } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";

const CHAT_VERSIONS_QUERY = "chat-versions";

export interface ChatEditHistory {
  readonly open: (edited: EditedMessage) => void;
  readonly sheet: ReactNode;
}

export function useChatEditHistory(agentId: string): ChatEditHistory {
  const acts = useHostActs();
  const [opened, setOpened] = useState<EditedMessage | undefined>(undefined);
  const messageId = opened?.messageId;

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const versions = useQuery({
    queryKey: [CHAT_VERSIONS_QUERY, accountId, agentId, messageId, opened?.editedAt],
    queryFn: () => acts[ACT_KIND.AGENTS_CHAT_VERSIONS]({ agentId, messageId: messageId ?? "" }),
    enabled: messageId !== undefined,
    retry: false,
  });

  const answered =
    versions.data !== undefined && "versions" in versions.data ? versions.data.versions : undefined;

  const read = editHistoryRead({
    isFetching: versions.isFetching,
    isError: versions.isError,
    versions: answered,
    refused: versions.data !== undefined && answered === undefined,
  });

  return {
    open: setOpened,
    sheet: (
      <EditHistorySheet
        look={
          opened === undefined
            ? undefined
            : { by: opened.by, current: { text: opened.text, writtenAt: opened.editedAt }, read }
        }
        onDismiss={() => setOpened(undefined)}
      />
    ),
  };
}
