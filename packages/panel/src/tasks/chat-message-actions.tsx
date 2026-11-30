import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { LinkDestination } from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatWorkWords } from "@repo/features/manager-chat-view";
import type { ContextMenuProps } from "@repo/ui";
import {
  BUTTON_SIZE,
  CopyIcon,
  HeldMessageAction,
  IconButton,
  MoreButton,
  moreLabel,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { AlarmClockIcon, GLYPH, ListTreeIcon, MessageSquareTextIcon } from "@repo/ui/icons";
import { type ReactNode, useState } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useMenuCopy } from "../copy-feedback.js";
import { useLinkItems } from "../copy-link-item.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { useMessageCopy } from "./copy-message.js";
import type { WordFiles } from "./file-chips.js";
import {
  type MessageRemind,
  messageRemindEntries,
  messageRemindGroups,
  removeDueEntries,
} from "./inbox-remind.js";
import {
  type ChatReact,
  ReactMessageActions,
  useChatReactionMenu,
} from "./manager-chat-reactions.js";
import { THREAD_WORDS } from "./manager-chat-threads.js";

/**
 * chat-message-actions.tsx -- what a message of a Manager's chat offers, wherever it is drawn: the bar over its corner under the pointer (👍, 👎, Add reaction, Reply in thread, Copy, Show work, Edit on the reader's own, Remind me about this, which opens the times, and ⋯), the menu its ⋯ opens (Copy link, Open in new tab where the window opens tabs, and Mark as unread), and the menu a right-click or a long press opens (every act: 👍, 👎, Add reaction ›, Reply in thread, Copy, Copy link, Edit, Mark as unread, Resolve, Remind me about this, and Show work).
 *
 * The chat, a thread's tab, and the Inbox feed's Manager cards draw every
 * message's actions from here, so a message offers the same wherever it
 * stands. The bar is a channel's: the reactions first, then Reply in
 * thread and Copy, the two a reader reaches for most, then Show work, then
 * Edit on the reader's own message alone, then Remind me about this (Change
 * reminder on the message the thread's reminder stands on, Remove reminder
 * inside), then the ⋯. The ⋯ holds only what
 * the bar leaves out, Copy link and Mark as unread, so it repeats nothing
 * the reader already sees; the right-click keeps the whole list, as a
 * system's context menu does. Resolve, on a message whose Inbox ask stands
 * open, stands on the right-click alone, beside the ask's own ×, settling
 * it without an answer as the Inbox's Resolve does (`inbox-close.tsx`). A
 * message is answered in its thread (Reply in thread), never by a quote of
 * it laid into the box.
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
  /** Sets the thread's one reminder on the message, or changes or removes it where it stands there; none where no reminder is set from here. */
  readonly remind?: MessageRemind | undefined;
  /** Removes the reminders that came due of the card the message stands in, where it sets no reminder of its own (`remind`), such as a member's answer to an ask; none where none came due. */
  readonly removeDue?: (() => void) | undefined;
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
 * A message's actions, its bar and its two menus built from one set of
 * offers. The right-click's menu leads with the reactions, as the bar does,
 * apart (`useChatReactionMenu`), then Reply in thread, then Copy of its
 * Markdown words, where it has any, carrying the files they name where the
 * message hands them down (`useMessageCopy`), then Copy link to the message
 * and Open in new tab, as Slack's menu offers it, where the surface hands
 * down a workspace to write it under; then apart Edit on the reader's own,
 * Mark as unread, Resolve where the message carries an open ask, Remind me
 * about this (or Change reminder and Remove reminder on the message the
 * thread's reminder stands on), and Show work or Hide work where the
 * message opens a turn that did work. The ⋯'s menu is Copy link, with Open
 * in new tab, and Mark as unread alone, what the bar leaves out.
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
  remind,
  removeDue,
}: MessageOffers): ChatMessageActions {
  const menuCopy = useMenuCopy();
  const copyMessage = useMessageCopy(files);
  // Note that the ⋯, the bar's reminder press, and the right-click open menus of their own, because the ⋯ holds only what the bar leaves out.
  const more = useMenu(true);
  const reminding = useMenu(remind !== undefined);
  const menu = useMenu(true);
  const linkItemsOf = useLinkItems();
  const linkItems = link === undefined ? [] : linkItemsOf(link);

  // Note that each act is one item, drawn on the bar or in the ⋯ and in the right-click's menu alike, so the two never word or mark it apart.
  const threadItem: MenuAction | undefined =
    onThread === undefined
      ? undefined
      : {
          label: THREAD_WORDS.REPLY,
          icon: <MessageSquareTextIcon aria-hidden="true" />,
          onSelect: onThread,
        };

  const copyItem: MenuAction | undefined =
    words === ""
      ? undefined
      : {
          label: ACTION_WORDS.COPY,
          icon: <CopyIcon aria-hidden="true" />,
          onSelect: () => menuCopy(() => copyMessage(words), ACTION_WORDS.COPIED),
        };

  const editItem: MenuAction | undefined =
    onEdit === undefined
      ? undefined
      : { label: REWIND_WORDS.EDIT, icon: <GLYPH.RENAME aria-hidden="true" />, onSelect: onEdit };

  const readItem =
    onMarkUnread === undefined
      ? undefined
      : commandAction(PANEL_COMMAND.MARK_UNREAD, onMarkUnread, undefined);

  const workItem: MenuAction | undefined =
    work === undefined
      ? undefined
      : {
          label: chatWorkWords(work.shown),
          icon: <ListTreeIcon aria-hidden="true" />,
          onSelect: work.onToggle,
        };

  const present = (...given: (MenuAction | undefined)[]): MenuAction[] =>
    given.filter((item): item is MenuAction => item !== undefined);

  const leading = [
    reactions?.items ?? [],
    [...present(threadItem, copyItem), ...linkItems],
    present(editItem),
    present(readItem),
    resolve === undefined ? [] : [resolve],
  ];

  // Note that the reminder's entries are built only as the menu opens, because each says its times in a date chip's words, which cost every message's every draw too much to build unseen.
  const groups = () =>
    [
      ...leading,
      remind === undefined ? removeDueEntries(removeDue) : messageRemindEntries(remind),
      present(workItem),
    ].filter((group) => group.length > 0);

  // Note that Open in new tab goes with Copy link (`linkItems`), so the keyboard reaches it from the ⋯ as the pointer does from a right-click.
  const moreItems = [...linkItems, ...present(readItem)];

  const offered =
    leading.some((group) => group.length > 0) ||
    remind !== undefined ||
    removeDue !== undefined ||
    workItem !== undefined;

  const moreOffered = moreItems.length > 0;

  // Note that each bar item is keyed by its act, never its words, because Show work turns to Hide work under the focus that pressed it.
  const barItems = (
    [
      ["thread", threadItem],
      ["copy", copyItem],
      ["work", workItem],
      ["edit", editItem],
    ] as const
  ).flatMap(([key, item]) => (item === undefined ? [] : [{ key, item }]));

  const remindLabel = remind?.holds === true ? REMIND_WORDS.CHANGE : REMIND_WORDS.ABOUT_THIS;

  const barred =
    reactions !== undefined || barItems.length > 0 || remind !== undefined || moreOffered;

  const bar = !barred ? null : (
    <>
      {reactions?.bar}
      {barItems.map(({ key, item }) => (
        <BarItem key={key} item={item} />
      ))}
      {remind === undefined ? null : (
        <HeldMessageAction>
          <Tooltip label={remindLabel}>
            <IconButton
              icon={<AlarmClockIcon aria-hidden="true" />}
              label={remindLabel}
              size={BUTTON_SIZE.COMPACT}
              {...reminding.trigger()}
            />
          </Tooltip>
        </HeldMessageAction>
      )}
      {moreOffered ? (
        <HeldMessageAction>
          <MoreButton thing={ACTION_WORDS.THING} size={BUTTON_SIZE.COMPACT} {...more.trigger()} />
        </HeldMessageAction>
      ) : null}
    </>
  );

  return {
    bar,
    contextMenu: offered ? menu.contextMenu() : undefined,
    held:
      menu.open !== undefined ||
      more.open !== undefined ||
      reminding.open !== undefined ||
      reactions?.picking === true,
    menu: (
      <>
        {!moreOffered || more.drawn === undefined ? null : (
          <ActionMenu
            label={moreLabel(ACTION_WORDS.THING)}
            menu={more.drawn}
            groups={[moreItems]}
            replayUnmasked
            onClose={more.close}
          />
        )}
        {remind === undefined || reminding.drawn === undefined ? null : (
          <ActionMenu
            label={remindLabel}
            menu={reminding.drawn}
            groups={messageRemindGroups(remind)}
            replayUnmasked
            onClose={reminding.close}
          />
        )}
        {!offered || menu.drawn === undefined ? null : (
          <ActionMenu
            label={moreLabel(ACTION_WORDS.THING)}
            menu={menu.drawn}
            groups={groups()}
            replayUnmasked
            onClose={menu.close}
          />
        )}
      </>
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
