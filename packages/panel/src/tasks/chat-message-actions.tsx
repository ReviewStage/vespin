import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import type { LinkDestination } from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatWorkWords } from "@repo/features/manager-chat-view";
import type { ContextMenuProps } from "@repo/ui";
import { BUTTON_SIZE, CopyIcon, HeldMessageAction, MoreButton, moreLabel, useMenu } from "@repo/ui";
import { GLYPH, ListTreeIcon, MessageSquareTextIcon } from "@repo/ui/icons";
import { type ReactNode, useState } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { LINK_COPY, useCopyToast, useMenuCopy } from "../copy-feedback.js";
import { useLinkItems, usePlaceLink } from "../copy-link-item.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { useMessageCopy } from "./copy-message.js";
import type { WordFiles } from "./file-chips.js";
import {
  type ChatReact,
  ReactMessageActions,
  useChatReactionMenu,
} from "./manager-chat-reactions.js";
import { THREAD_WORDS } from "./manager-chat-threads.js";

/**
 * chat-message-actions.tsx -- what a message of a Manager's chat offers, wherever it is drawn: the bar over its corner under the pointer (👍, 👎, Add reaction, Reply in thread, Copy link, Mark as unread, Edit on the reader's own, and ⋯), and the menu its ⋯, a right-click, or a long press opens (👍, 👎, Add reaction ›, Reply in thread, Copy, Copy link, Edit, Mark as unread, Resolve, and Show work).
 *
 * The chat, a thread's tab, and the Inbox feed's Manager cards draw every
 * message's actions from here, so a message offers the same wherever it
 * stands. The bar is a channel's: the reactions first, then Reply in
 * thread and Copy link, the two a reader reaches for most, then Mark as
 * unread, then Edit on the reader's own message alone, last so the presses
 * before it stand in the same place on every message, then the ⋯ that
 * opens the whole menu, the same one a right-click opens, so nothing the
 * bar leaves out is out of reach. Mark as unread and Edit stand in the
 * menu too, and Resolve, on a message whose Inbox ask stands open, stands
 * there alone, settling it without an answer as the Inbox's Resolve does
 * (`inbox-close.tsx`). A message is answered in its thread
 * (Reply in thread), never by a quote of it laid into the box.
 */

/** The words of a chat message's actions. */
const ACTION_WORDS = {
  COPY: "Copy",
  COPIED: "Message copied",
  /** What its ⋯ and its menu are named by: "Message actions" (`moreLabel`). */
  THING: "Message",
} as const;

/** One of the menu's items standing on the bar too, as its glyph with its words as its hint. */
function BarItem({ item }: { item: MenuAction }): ReactNode {
  return (
    <MessageAction label={item.label} tooltip onClick={item.onSelect}>
      {item.icon}
    </MessageAction>
  );
}

/** A message's reactions as its actions offer them: the presses first on its bar, the items its menu leads with, and whether its Add reaction picker stands open. */
interface MessageReactions {
  readonly bar: ReactNode;
  readonly items: ReturnType<typeof useChatReactionMenu>;
  readonly picking: boolean;
}

/** What any message offers, each only where it is given. */
export interface MessageOffers {
  /** Its Markdown words, which Copy copies; none to copy where it is empty. */
  readonly words: string;
  /** The files its words name, which Copy carries beside them; read from around the message where none are given (`useMessageCopy`). */
  readonly files?: Pick<WordFiles, "file"> | undefined;
  /** Its reactions; none where it takes none, as an Inbox item's message takes none. */
  readonly reactions?: MessageReactions | undefined;
  /** Opens the message's thread, which Reply in thread presses; none where no thread opens from here. */
  readonly onThread?: (() => void) | undefined;
  /** The place the message is linked by, which Copy link copies; none where it has no link. */
  readonly link?: LinkDestination | undefined;
  /** Opens the reader's own message for writing again; none on anyone else's. */
  readonly onEdit?: (() => void) | undefined;
  /** Moves the reader's mark back to just before the message; none where the mark does not move from here. */
  readonly onMarkUnread?: (() => void) | undefined;
  /** Shows or hides the work of the turn the message opens; none on a message that opens no work. */
  readonly work?: ChatWorkToggle | undefined;
  /** Resolves the open Inbox item the message carries without an answer, as the Inbox's Resolve does (`resolveAction`); none where it carries none open. */
  readonly resolve?: MenuAction | undefined;
}

/** What a chat message offers: what any message does, and its reactions where `react` is given. */
export interface ChatMessageOffers extends Omit<MessageOffers, "words" | "files" | "reactions"> {
  readonly message: ManagerChatLiveMessage;
  /** Gives the message the reader's reaction of any emoji, or takes it off; none where reactions are not offered. */
  readonly react?: ChatReact | undefined;
}

/** A chat message's actions: the bar over its corner (`ChannelMessage`'s `actions`), none where it offers nothing, what its row spreads to open its menu on a right-click, none where it offers nothing, and the menu to draw beside the row. */
export interface ChatMessageActions {
  readonly bar: ReactNode;
  readonly contextMenu: ContextMenuProps | undefined;
  /** Whether its menu or its Add reaction picker stands open, which holds its row lit and its bar up (`ChannelMessage`'s `held`). */
  readonly held: boolean;
  readonly menu: ReactNode;
}

/**
 * A message's actions, its bar and its menu built from one set of
 * offers. The menu leads with the reactions, as the bar does, apart
 * (`useChatReactionMenu`), then Reply in thread, then Copy
 * of its Markdown words, where it has any, carrying the files they name
 * where the message hands them down (`useMessageCopy`), then Copy link to the message
 * and Open in new tab, as Slack's menu offers it, where the surface hands
 * down a workspace to write it under; then apart Edit on the reader's own,
 * Mark as unread, Resolve where the message carries an open ask, and Show
 * work or Hide work where the message opens a turn that did work.
 */
export function useMessageActions({
  words,
  files,
  reactions,
  onThread,
  link,
  onEdit,
  onMarkUnread,
  work,
  resolve,
}: MessageOffers): ChatMessageActions {
  const copy = useCopyToast();
  const menuCopy = useMenuCopy();
  const copyMessage = useMessageCopy(files);
  const menu = useMenu(true);
  const linkItemsOf = useLinkItems();
  const placeLink = usePlaceLink();
  const linkItems = link === undefined ? [] : linkItemsOf(link);
  const linked = link === undefined ? undefined : placeLink(link);

  const items = [
    ...(onThread === undefined
      ? []
      : [
          {
            label: THREAD_WORDS.REPLY,
            icon: <MessageSquareTextIcon aria-hidden="true" />,
            onSelect: onThread,
          },
        ]),
    ...(words === ""
      ? []
      : [
          {
            label: ACTION_WORDS.COPY,
            icon: <CopyIcon aria-hidden="true" />,
            onSelect: () => menuCopy(() => copyMessage(words), ACTION_WORDS.COPIED),
          },
        ]),
    ...linkItems,
  ];

  // Note that Edit and Mark as unread are one item each, drawn on the bar and in the menu alike, so the two never word or mark them apart.
  const editItem: MenuAction | undefined =
    onEdit === undefined
      ? undefined
      : { label: REWIND_WORDS.EDIT, icon: <GLYPH.RENAME aria-hidden="true" />, onSelect: onEdit };

  const readItem =
    onMarkUnread === undefined
      ? undefined
      : commandAction(PANEL_COMMAND.MARK_UNREAD, onMarkUnread, undefined);

  const editItems = editItem === undefined ? [] : [editItem];
  const readItems = readItem === undefined ? [] : [readItem];
  const resolveItems = resolve === undefined ? [] : [resolve];

  const workItems =
    work === undefined
      ? []
      : [
          {
            label: chatWorkWords(work.shown),
            icon: <ListTreeIcon aria-hidden="true" />,
            onSelect: work.onToggle,
          },
        ];

  const groups = [reactions?.items ?? [], items, editItems, readItems, resolveItems, workItems].filter(
    (group) => group.length > 0,
  );

  const offered = groups.length > 0;

  const barred =
    reactions !== undefined || onThread !== undefined || linked !== undefined || offered;

  const bar = !barred ? null : (
    <>
      {reactions?.bar}
      {onThread === undefined ? null : (
        <MessageAction label={THREAD_WORDS.REPLY} tooltip onClick={onThread}>
          <MessageSquareTextIcon />
        </MessageAction>
      )}
      {linked === undefined ? null : (
        <MessageAction
          label={LINK_COPY.LABEL}
          tooltip
          onClick={() => copy(linked, LINK_COPY.COPIED)}
        >
          <GLYPH.LINK />
        </MessageAction>
      )}
      {readItem === undefined ? null : <BarItem item={readItem} />}
      {editItem === undefined ? null : <BarItem item={editItem} />}
      {offered ? (
        <HeldMessageAction>
          <MoreButton thing={ACTION_WORDS.THING} size={BUTTON_SIZE.COMPACT} {...menu.trigger()} />
        </HeldMessageAction>
      ) : null}
    </>
  );

  return {
    bar,
    contextMenu: offered ? menu.contextMenu() : undefined,
    held: menu.open !== undefined || reactions?.picking === true,
    menu:
      !offered || menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(ACTION_WORDS.THING)}
          menu={menu.drawn}
          groups={groups}
          replayUnmasked
          onClose={menu.close}
        />
      ),
  };
}

/** A chat message's actions (`useMessageActions`), its reactions first on its bar and in its menu where `react` is given. */
export function useChatMessageActions({
  message,
  react,
  ...offers
}: ChatMessageOffers): ChatMessageActions {
  const [picking, setPicking] = useState(false);
  const items = useChatReactionMenu(message, react);

  return useMessageActions({
    ...offers,
    words: message.text,
    reactions:
      react === undefined
        ? undefined
        : {
            bar: (
              <ReactMessageActions
                message={message}
                react={react}
                picking={picking}
                onPicking={setPicking}
              />
            ),
            items,
            picking,
          },
  });
}
