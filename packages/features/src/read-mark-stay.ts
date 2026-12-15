import { READ_MARK, type ReadMark, unreadThroughOf } from "./read-mark.js";

export type StayLook = (id: string, readMark: ReadMark) => void;

export interface ReadMarkStay {
  readonly open: (id: string) => void;
  readonly moved: (id: string, at: number | undefined) => void;
  readonly seen: (id: string) => void;
  readonly left: () => void;
  readonly holdUnread: (id: string) => () => boolean;
}

export interface ChatMark {
  readonly saidAt?: number | undefined;
  readonly readThrough?: number | undefined;
  readonly markedUnread?: boolean | undefined;
}

export interface ChatStay {
  readonly agentId: string | undefined;
  readonly newAfter: number | undefined;
  readonly newOverOwn: boolean;
}

export function readMarkStay(look: StayLook): ReadMarkStay {
  let held = false;
  let away = true;
  let shown: { id: string; at: number | undefined } | undefined;

  const quiet = (id: string, readMark: ReadMark) => {
    if (!held) look(id, readMark);
  };

  return {
    open: (id) => {
      held = false;
      away = false;
      shown = undefined;
      look(id, READ_MARK.READ);
    },
    moved: (id, at) => {
      if (away) return;
      const was = shown;
      shown = { id, at };

      if (was?.id !== id || was.at === at) return;
      quiet(id, READ_MARK.SEEN);
    },
    seen: (id) => quiet(id, READ_MARK.SEEN),
    left: () => {
      away = true;
      shown = undefined;
    },
    holdUnread: (id) => {
      const before = held;
      held = true;

      return () => {
        held = before;

        if (!before && !away) look(id, READ_MARK.SEEN);

        return before;
      };
    },
  };
}

function chatSaidPastRead(mark: ChatMark | undefined): boolean {
  return (
    mark?.saidAt !== undefined && mark.readThrough !== undefined && mark.saidAt > mark.readThrough
  );
}

export function chatMarkUnread(mark: ChatMark | undefined): boolean {
  return mark?.markedUnread === true || chatSaidPastRead(mark);
}

export function openedChatStay(agentId: string | undefined, mark: ChatMark | undefined): ChatStay {
  const marked = mark?.markedUnread === true;

  return {
    agentId,
    newAfter: chatMarkUnread(mark) ? mark?.readThrough : undefined,
    newOverOwn: marked,
  };
}

export function unreadChatStay(agentId: string, sentAt: number): ChatStay {
  return { agentId, newAfter: unreadThroughOf(sentAt), newOverOwn: true };
}

export interface UnreadHolds {
  readonly holdUnread: (id: string) => () => void;
  readonly opened: (id: string) => void;
  readonly reads: (id: string, unread: boolean) => boolean;
}

export function unreadHolds(): UnreadHolds {
  const held = new Set<string>();

  return {
    holdUnread: (id) => {
      held.add(id);

      return () => held.delete(id);
    },
    opened: (id) => {
      held.delete(id);
    },
    reads: (id, unread) => unread && !held.has(id),
  };
}

export function returnedChatStay(
  agentId: string,
  mark: ChatMark | undefined,
  leftAt: number,
): ChatStay {
  const opened = openedChatStay(agentId, mark);

  return opened.newAfter === undefined ? { agentId, newAfter: leftAt, newOverOwn: false } : opened;
}
