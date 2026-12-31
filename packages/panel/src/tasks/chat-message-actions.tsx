import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  CHAT_THREAD_DELETE_WORDS,
  CHAT_THREAD_WORDS,
  chatThreadDeleteBody,
  chatWorkWords,
} from "@repo/features/manager-chat-view";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { ContextMenuProps, DialogQuestion, MenuPlacement } from "@repo/ui";
import {
  BUTTON_SIZE,
  CONFIRM_LOSS,
  ConfirmDialog,
  CopyIcon,
  MoreButton,
  moreLabel,
  useConfirmDialog,
  useMenu,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { GLYPH, ListTreeIcon, MessageSquareTextIcon } from "@repo/ui/icons";
import { type ReactNode, useRef, useState } from "react";
import { MessageAction } from "../ai-elements/message.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useMenuCopy } from "../copy-feedback.js";
import { useLinkItems } from "../copy-link-item.js";
import { ActionMenu, type MenuAction, type MenuEntry } from "../desktop/action-menu.js";
import { confirmFailure } from "../failure-report.js";
import type { ChatWorkToggle } from "./chat-work.js";
import { useMessageCopy } from "./copy-message.js";
import type { WordFiles } from "./file-chips.js";
import { ForwardMark, forwardItem, useForward } from "./forward-message.js";
import { laterEntry, removeDueEntries, useLaterPicker } from "./inbox-remind.js";
import { type ChatPin, chatPinItem } from "./manager-chat-pins.js";
import {
  type ChatReact,
  ReactMessageActions,
  useChatReactionMenu,
} from "./manager-chat-reactions.js";
import type { MessageLater } from "./message-later.js";
import { keyedIn, keyedLinks, MESSAGE_MENU_CHORD } from "./message-menu-chords.js";
import { type RawOffer, useRawText } from "./raw-text-dialog.js";

const ACTION_WORDS = {
  COPY: "Copy",
  COPIED: "Message copied",
  THING: "Message",
} as const;

function BarItem({ item }: { item: MenuAction }): ReactNode {
  return (
    <MessageAction label={item.label} onClick={item.onSelect}>
      {item.icon}
    </MessageAction>
  );
}

export interface ThreadDeleteOffer {
  readonly replies: number;
  readonly onDelete: () => void;
}

function threadDeleteQuestion({ replies }: ThreadDeleteOffer): DialogQuestion {
  return {
    title:
      replies === 0
        ? CHAT_THREAD_DELETE_WORDS.MESSAGE_TITLE
        : CHAT_THREAD_DELETE_WORDS.THREAD_TITLE,
    body: chatThreadDeleteBody(replies),
    verb: replies === 0 ? CHAT_THREAD_DELETE_WORDS.MESSAGE : CHAT_THREAD_DELETE_WORDS.THREAD,
    running: CHAT_THREAD_DELETE_WORDS.RUNNING,
    loss: CONFIRM_LOSS.IRREVERSIBLE,
  };
}

interface MessageReactions {
  readonly bar: ReactNode;
  readonly items: ReturnType<typeof useChatReactionMenu>;
  readonly picking: boolean;
}

export interface MessageOffers {
  readonly words: string;
  readonly files?: Pick<WordFiles, "file"> | undefined;
  readonly reactions?: MessageReactions | undefined;
  readonly onThread?: (() => void) | undefined;
  readonly pin?: MenuAction | undefined;
  readonly link?: LinkDestination | undefined;
  readonly forwards?: LinkedMessageKey | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly onMarkUnread?: (() => void) | undefined;
  readonly work?: ChatWorkToggle | undefined;
  readonly resolve?: MenuAction | undefined;
  readonly resolveThread?: MenuAction | undefined;
  readonly later?: MessageLater | undefined;
  readonly removeDue?: (() => void) | undefined;
  readonly deleteThread?: ThreadDeleteOffer | undefined;
  readonly discard?: MenuAction | undefined;
  readonly send?: MenuAction | undefined;
  readonly raw?: RawOffer | undefined;
}

export interface ChatMessageActions {
  readonly bar: ReactNode;
  readonly contextMenu: ContextMenuProps | undefined;
  readonly forwards: boolean;
  readonly held: boolean;
  readonly menu: ReactNode;
}

export function useMessageActions({
  words,
  files,
  reactions,
  onThread,
  pin,
  link,
  forwards = link?.kind === LINK_DESTINATION.MESSAGE ? link : undefined,
  onEdit,
  onMarkUnread,
  work,
  resolve,
  resolveThread,
  later,
  removeDue,
  deleteThread,
  discard,
  send,
  raw,
}: MessageOffers): ChatMessageActions {
  const menuCopy = useMenuCopy();
  const copyMessage = useMessageCopy(files);
  const more = useMenu(true);
  const menu = useMenu(true);
  const room = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.body);
  const picker = useLaterPicker(room);
  const linkItemsOf = useLinkItems();
  const linkItems = link === undefined ? [] : keyedLinks(linkItemsOf(link));
  const rawText = useRawText(raw);

  const threadItem: MenuAction | undefined =
    onThread === undefined
      ? undefined
      : {
          label: CHAT_THREAD_WORDS.REPLY,
          icon: <MessageSquareTextIcon aria-hidden="true" />,
          onSelect: onThread,
          chord: MESSAGE_MENU_CHORD.THREAD,
        };

  const forward = useForward(forwards);

  const copyItem: MenuAction | undefined =
    words === ""
      ? undefined
      : {
          label: ACTION_WORDS.COPY,
          icon: <CopyIcon aria-hidden="true" />,
          onSelect: () => menuCopy(() => copyMessage(words), ACTION_WORDS.COPIED),
          chord: MESSAGE_MENU_CHORD.COPY,
        };

  const editItem: MenuAction | undefined =
    onEdit === undefined
      ? undefined
      : {
          label: REWIND_WORDS.EDIT,
          icon: <GLYPH.RENAME aria-hidden="true" />,
          onSelect: onEdit,
          chord: resolve === undefined ? MESSAGE_MENU_CHORD.EDIT : undefined,
        };

  const readItem = keyedIn(
    onMarkUnread === undefined
      ? undefined
      : commandAction(PANEL_COMMAND.MARK_UNREAD, onMarkUnread, undefined),
    MESSAGE_MENU_CHORD.UNREAD,
  );

  const pinItem = keyedIn(pin, MESSAGE_MENU_CHORD.PIN);

  const resolveItem = keyedIn(resolve, MESSAGE_MENU_CHORD.RESOLVE);

  const workItem: MenuAction | undefined =
    work === undefined
      ? undefined
      : {
          label: chatWorkWords(work.shown),
          icon: <ListTreeIcon aria-hidden="true" />,
          onSelect: work.onToggle,
        };

  const deleting = useConfirmDialog(
    neverBusyAct(() => deleteThread?.onDelete()),
    confirmFailure(FAILURE_SURFACE.ACT),
    { subject: deleteThread !== undefined },
  );

  const deleteItem: MenuAction | undefined =
    deleteThread === undefined
      ? undefined
      : {
          label:
            deleteThread.replies === 0
              ? CHAT_THREAD_DELETE_WORDS.MESSAGE
              : CHAT_THREAD_DELETE_WORDS.THREAD,
          icon: <GLYPH.DELETE aria-hidden="true" />,
          danger: true,
          onSelect: deleting.ask,
          chord: MESSAGE_MENU_CHORD.DELETE,
        };

  const present = (...given: (MenuAction | undefined)[]): MenuAction[] =>
    given.filter((item): item is MenuAction => item !== undefined);

  const pickFrom = (placement: MenuPlacement | undefined) =>
    later === undefined || placement === undefined
      ? undefined
      : () =>
          picker.pick(
            { left: placement.x, top: placement.y, bottom: placement.y },
            (at) => later.onLater(at),
            later.at,
          );

  const addReaction = reactions?.items ?? [];

  const sections = (
    placement: MenuPlacement | undefined,
    leading: readonly MenuEntry[],
    worked: readonly MenuEntry[],
  ): MenuEntry[][] =>
    [
      [...leading],
      [...present(pinItem, copyItem), ...linkItems, ...present(rawText.item)],
      present(send, editItem),
      present(readItem),
      present(resolveItem, resolveThread),
      later === undefined
        ? removeDueEntries(removeDue)
        : [{ ...laterEntry(later, pickFrom(placement)), chord: MESSAGE_MENU_CHORD.LATER }],
      [...worked],
      present(discard, deleteItem),
    ].filter((group) => group.length > 0);

  const forwarding = forwardItem(forward);

  const contextLeading = [...addReaction, ...present(threadItem, forwarding)];

  const groups = () => sections(menu.open?.placement, contextLeading, present(workItem));

  const moreGroups = () => sections(more.open?.placement, present(forwarding), []);

  const offered =
    later !== undefined || sections(undefined, contextLeading, present(workItem)).length > 0;

  const moreOffered =
    later !== undefined || sections(undefined, present(forwarding), []).length > 0;

  const barItems = (
    [
      ["work", workItem],
      ["discard", discard],
      ["edit", editItem],
      ["send", send],
      ["resolveThread", resolveThread],
    ] as const
  ).flatMap(([key, item]) => (item === undefined ? [] : [{ key, item }]));

  const barred =
    reactions !== undefined || threadItem !== undefined || barItems.length > 0 || moreOffered;

  const bar = !barred ? null : (
    <>
      {reactions?.bar}
      {threadItem === undefined ? null : <BarItem item={threadItem} />}
      <ForwardMark forward={forward} />
      {barItems.map(({ key, item }) => (
        <BarItem key={key} item={item} />
      ))}
      {moreOffered ? (
        <MessageAction
          render={
            <MoreButton thing={ACTION_WORDS.THING} size={BUTTON_SIZE.COMPACT} {...more.trigger()} />
          }
        />
      ) : null}
    </>
  );

  return {
    bar,
    contextMenu: offered ? menu.contextMenu() : undefined,
    forwards: forward !== undefined,
    held: menu.open !== undefined || more.open !== undefined || reactions?.picking === true,
    menu: (
      <>
        {picker.popover}
        {rawText.dialog}
        {deleteThread === undefined ? null : (
          <ConfirmDialog open confirm={deleting} question={threadDeleteQuestion(deleteThread)} />
        )}
        {!moreOffered || more.drawn === undefined ? null : (
          <ActionMenu
            label={moreLabel(ACTION_WORDS.THING)}
            menu={more.drawn}
            groups={moreGroups()}
            onClose={more.close}
          />
        )}
        {!offered || menu.drawn === undefined ? null : (
          <ActionMenu
            label={moreLabel(ACTION_WORDS.THING)}
            menu={menu.drawn}
            groups={groups()}
            onClose={menu.close}
          />
        )}
      </>
    ),
  };
}

export interface ChatMarks {
  readonly message: ManagerChatLiveMessage;
  readonly react: ChatReact;
  readonly pin: ChatPin;
}

export function useChatMarkOffers(
  message: ManagerChatLiveMessage | undefined,
  react: ChatReact | undefined,
  pin: ChatPin | undefined,
): Pick<MessageOffers, "reactions" | "pin"> {
  const [picking, setPicking] = useState(false);
  const items = useChatReactionMenu(message, react);

  if (message === undefined) return {};

  return {
    pin: chatPinItem(message, pin),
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
  };
}
