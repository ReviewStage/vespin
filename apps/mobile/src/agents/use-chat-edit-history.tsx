import { signedInAccountId } from "@repo/credentials/snapshot";
import { EDIT_HISTORY_READ, type EditHistoryRead } from "@repo/features/manager-chat-view";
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

export interface VersionedMessage {
  readonly messageId: string;
  readonly editedAt: number | null;
}

export function useChatVersions(
  agentId: string,
  versioned: VersionedMessage | undefined,
): EditHistoryRead {
  const acts = useHostActs();
  const messageId = versioned?.messageId;

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const versions = useQuery({
    queryKey: [CHAT_VERSIONS_QUERY, accountId, agentId, messageId, versioned?.editedAt],
    queryFn: () => acts[ACT_KIND.AGENTS_CHAT_VERSIONS]({ agentId, messageId: messageId ?? "" }),
    enabled: messageId !== undefined,
    retry: false,
  });

  return versions.isError ||
    (versions.isPaused && versions.data === undefined) ||
    (versions.data !== undefined && !("versions" in versions.data))
    ? { state: EDIT_HISTORY_READ.FAILED }
    : versions.data === undefined
      ? { state: EDIT_HISTORY_READ.READING }
      : { state: EDIT_HISTORY_READ.READ, versions: versions.data.versions };
}

export function useChatEditHistory(agentId: string): ChatEditHistory {
  const [opened, setOpened] = useState<EditedMessage | undefined>(undefined);
  const read = useChatVersions(agentId, opened);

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
