import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import { INBOX_READ_MARK } from "@repo/features/inbox-list-model";
import { CHAT_THREAD_WORDS, chatWorkWords } from "@repo/features/manager-chat-view";
import { RAW_TEXT_WORDS } from "@repo/features/raw-text";
import { GLYPH } from "./glyph.js";
import type { HeldAct } from "./held-menu.js";
import type { LongPressGroup } from "./row-menu-model.js";

export interface ChatMessageOwnDoors {
  readonly edit?: (() => void) | undefined;
  readonly markUnread?: (() => void) | undefined;
  readonly resolve?: (() => void) | undefined;
  readonly raw?: (() => void) | undefined;
}

export interface ChatMessageMenuDoors {
  readonly reply?: (() => void) | undefined;
  readonly work?: { readonly shown: boolean; readonly onToggle: () => void } | undefined;
  readonly acts?: readonly HeldAct[] | undefined;
  readonly reactions?: readonly LongPressGroup[] | undefined;
  readonly later?: readonly LongPressGroup[] | undefined;
}

export interface ChatMessageMenu {
  readonly lead: readonly HeldAct[];
  readonly more: readonly HeldAct[];
  readonly groups: readonly LongPressGroup[];
}

function act(label: string, symbol: HeldAct["symbol"], onPress: (() => void) | undefined) {
  return onPress === undefined ? [] : [{ label, symbol, onPress }];
}

export function chatMessageActs(doors: ChatMessageOwnDoors): readonly HeldAct[] {
  return [
    ...act(REWIND_WORDS.EDIT, GLYPH.EDIT_MESSAGE, doors.edit),
    ...act(INBOX_READ_MARK.UNREAD, GLYPH.MARK_UNREAD, doors.markUnread),
    ...act(RESOLVE, GLYPH.RESOLVED, doors.resolve),
    ...act(RAW_TEXT_WORDS.VIEW, GLYPH.RAW_TEXT, doors.raw),
  ];
}

export function chatMessageMenu(doors: ChatMessageMenuDoors): ChatMessageMenu {
  const { work } = doors;

  const lead: readonly HeldAct[] = [
    ...act(CHAT_THREAD_WORDS.REPLY, GLYPH.REPLY_IN_THREAD, doors.reply),
    ...(work === undefined ? [] : act(chatWorkWords(work.shown), GLYPH.SHOW_WORK, work.onToggle)),
  ];

  return {
    lead,
    more: [...lead, ...(doors.acts ?? [])],
    groups: [...(doors.reactions ?? []), ...(doors.later ?? [])],
  };
}
