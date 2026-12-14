import { inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_ASK, type InboxItem } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskOf } from "@repo/features/manager-chat-ask";
import { storedTitle } from "@repo/features/plain-words";
import {
  IconButton,
  LIST_ROW_ACTIONS,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_VARIANT,
  List,
  ListRow,
  PAGER_AXIS,
  Pager,
  Tooltip,
} from "@repo/ui";
import { MessageSquareTextIcon } from "@repo/ui/icons";
import { memo, type ReactNode, useMemo, useState } from "react";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { inboxItemGlyph } from "./inbox-item-parts.js";
import { useChatAsks } from "./manager-chat-ask.js";
import { useThreadDoors } from "./manager-chat-threads.js";

const ASK_DOCK_WORDS = {
  LABEL: "Open questions",
  OPEN: "Open thread",
  PREVIOUS: "Previous question",
  NEXT: "Next question",
} as const;

interface OpenReaderAsk {
  readonly messageId: string;
  readonly root: string;
  readonly item: InboxItem;
}

export const ManagerAskDock = memo(function ManagerAskDock({
  agentId,
  rootOf,
}: {
  agentId: string;
  rootOf?: ((messageId: string) => string | undefined) | undefined;
}): ReactNode {
  const asks = useChatAsks();
  const opener = useThreadDoors();
  const [pickedId, setPickedId] = useState<string | undefined>(undefined);

  const openAsks = useMemo<readonly OpenReaderAsk[]>(() => {
    if (asks === undefined || opener === undefined) return [];
    const found: OpenReaderAsk[] = [];

    for (const [messageId, item] of asks.byMessage) {
      const ask = chatAskOf(item, asks.readerId);

      if (ask?.kind !== CHAT_ASK.READER || ask.ask.type === INBOX_ASK.SETUP) continue;
      const root = rootOf?.(messageId) ?? messageId;

      found.push({ messageId, root, item });
    }

    return found.toSorted(
      (one, other) =>
        other.item.updatedAt - one.item.updatedAt || one.messageId.localeCompare(other.messageId),
    );
  }, [asks, opener, rootOf]);

  if (opener === undefined || openAsks.length === 0) return null;

  const pickedIndex =
    pickedId === undefined
      ? 0
      : Math.max(
          0,
          openAsks.findIndex((each) => each.messageId === pickedId),
        );

  const current = openAsks[pickedIndex];

  if (current === undefined) return null;

  const openCurrent = () => {
    if (opener.onOpenMessage !== undefined) opener.onOpenMessage(current.messageId);
    else opener.onOpen({ agentId, root: current.root });
  };

  const step = (delta: number) => {
    const next = openAsks[(pickedIndex + delta + openAsks.length) % openAsks.length];

    if (next !== undefined) setPickedId(next.messageId);
  };

  const isOpen = opener.open === current.root;

  return (
    <div className={`manager-ask-dock ${COMPOSER_DOCK_CLASS}`}>
      <List label={ASK_DOCK_WORDS.LABEL} variant={LIST_VARIANT.CARD} fingerTall>
        <ListRow
          leading={inboxItemGlyph(inboxRowOf(current.item))}
          title={storedTitle(current.item.title)}
          titleReplayMasked
          current={isOpen ? LIST_ROW_CURRENT.ITEM : undefined}
          currentLook={isOpen ? LIST_ROW_CURRENT_LOOK.TINT : undefined}
          onPress={openCurrent}
          actionsAt={LIST_ROW_ACTIONS.ALWAYS}
          actions={
            <>
              {openAsks.length > 1 ? (
                <Pager
                  axis={PAGER_AXIS.HORIZONTAL}
                  place={{ at: pickedIndex + 1, total: openAsks.length }}
                  previous={{
                    label: ASK_DOCK_WORDS.PREVIOUS,
                    onStep: () => step(-1),
                  }}
                  next={{
                    label: ASK_DOCK_WORDS.NEXT,
                    onStep: () => step(1),
                  }}
                />
              ) : null}
              <Tooltip label={ASK_DOCK_WORDS.OPEN}>
                <IconButton
                  icon={<MessageSquareTextIcon aria-hidden="true" />}
                  label={ASK_DOCK_WORDS.OPEN}
                  onClick={openCurrent}
                />
              </Tooltip>
            </>
          }
        />
      </List>
    </div>
  );
});
