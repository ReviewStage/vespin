import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { LinkDestination } from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatWorkWords } from "@repo/features/manager-chat-view";
import type { ContextMenuProps, MenuPlacement } from "@repo/ui";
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
import { type ReactNode, useRef, useState } from "react";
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
  useRemindPicker,
} from "./inbox-remind.js";
import { type ChatPin, chatPinItem } from "./manager-chat-pins.js";
import {
  type ChatReact,
  ReactMessageActions,
  useChatReactionMenu,
} from "./manager-chat-reactions.js";
import { THREAD_WORDS } from "./manager-chat-threads.js";

const ACTION_WORDS = {
  COPY: "Copy",
  COPIED: "Message copied",
  THING: "Message",
} as const;

function BarItem({ item }: { item: MenuAction }): ReactNode {
  return (
    <MessageAction label={item.label} tooltip onClick={item.onSelect}>
      {item.icon}
    </MessageAction>
  );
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
  readonly onEdit?: (() => void) | undefined;
  readonly onMarkUnread?: (() => void) | undefined;
  readonly work?: ChatWorkToggle | undefined;
  readonly resolve?: MenuAction | undefined;
  readonly remind?: MessageRemind | undefined;
  readonly removeDue?: (() => void) | undefined;
}

export interface ChatMessageOffers
  extends Omit<MessageOffers, "words" | "files" | "reactions" | "pin"> {
  readonly message: ManagerChatLiveMessage;
  readonly react?: ChatReact | undefined;
  readonly pin?: ChatPin | undefined;
}

export interface ChatMessageActions {
  readonly bar: ReactNode;
  readonly contextMenu: ContextMenuProps | undefined;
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
  onEdit,
  onMarkUnread,
  work,
  resolve,
  remind,
  removeDue,
}: MessageOffers): ChatMessageActions {
  const menuCopy = useMenuCopy();
  const copyMessage = useMessageCopy(files);
  const more = useMenu(true);
  const reminding = useMenu(remind !== undefined);
  const menu = useMenu(true);
  const room = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.body);
  const picker = useRemindPicker(room);
  const linkItemsOf = useLinkItems();
  const linkItems = link === undefined ? [] : linkItemsOf(link);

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
    [...present(threadItem, pin, copyItem), ...linkItems],
    present(editItem),
    present(readItem),
    resolve === undefined ? [] : [resolve],
  ];

  const pickFrom = (placement: MenuPlacement | undefined) =>
    remind === undefined || placement === undefined
      ? undefined
      : () =>
          picker.pick(
            { left: placement.x, top: placement.y, bottom: placement.y },
            (at) => remind.onRemind(at),
            remind.at,
          );

  const groups = () =>
    [
      ...leading,
      remind === undefined
        ? removeDueEntries(removeDue)
        : messageRemindEntries(remind, pickFrom(menu.open?.placement)),
      present(workItem),
    ].filter((group) => group.length > 0);

  const moreItems = [...linkItems, ...present(readItem)];

  const offered =
    leading.some((group) => group.length > 0) ||
    remind !== undefined ||
    removeDue !== undefined ||
    workItem !== undefined;

  const moreOffered = moreItems.length > 0;

  const barItems = (
    [
      ["thread", threadItem],
      ["copy", copyItem],
      ["work", workItem],
      ["edit", editItem],
      ["pin", pin],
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
        {picker.popover}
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
            groups={messageRemindGroups(remind, pickFrom(reminding.open?.placement))}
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

export function useChatMessageActions({
  message,
  react,
  pin,
  ...offers
}: ChatMessageOffers): ChatMessageActions {
  const [picking, setPicking] = useState(false);
  const items = useChatReactionMenu(message, react);

  return useMessageActions({
    ...offers,
    words: message.text,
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
  });
}
