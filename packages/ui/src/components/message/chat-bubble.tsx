import { CHAT_RUN, CHAT_SIDE, type ChatRun, type ChatSide } from "@repo/features/chat-place";
import type { ReactNode } from "react";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { type ContextMenuProps, withContextMenu, yieldingToInner } from "../menu/context-menu.js";
import { type MessageLineInset, OPENING_INSET } from "./message-line.js";

export { CHAT_RUN, CHAT_SIDE, type ChatRun, type ChatSide };

const RUN_CORNERS: Record<ChatSide, Record<ChatRun, string>> = {
  [CHAT_SIDE.SENT]: {
    [CHAT_RUN.ALONE]: "",
    [CHAT_RUN.FIRST]: "rounded-br-ui-6",
    [CHAT_RUN.MIDDLE]: "rounded-r-ui-6",
    [CHAT_RUN.LAST]: "rounded-tr-ui-6",
  },
  [CHAT_SIDE.RECEIVED]: {
    [CHAT_RUN.ALONE]: "",
    [CHAT_RUN.FIRST]: "rounded-bl-ui-6",
    [CHAT_RUN.MIDDLE]: "rounded-l-ui-6",
    [CHAT_RUN.LAST]: "rounded-tl-ui-6",
  },
};

const SIDE_FLOW: Record<ChatSide, string> = {
  [CHAT_SIDE.SENT]: "flex-row-reverse",
  [CHAT_SIDE.RECEIVED]: "",
};

const BESIDE_PLACE: Record<ChatSide, string> = {
  [CHAT_SIDE.SENT]: "end-full me-ui-4",
  [CHAT_SIDE.RECEIVED]: "start-full ms-ui-4",
};

const AVATAR_SHOWN: Record<ChatRun, boolean> = {
  [CHAT_RUN.ALONE]: true,
  [CHAT_RUN.FIRST]: false,
  [CHAT_RUN.MIDDLE]: false,
  [CHAT_RUN.LAST]: true,
};

export function chatRunOf(opens: boolean, closes: boolean): ChatRun {
  if (opens) return closes ? CHAT_RUN.ALONE : CHAT_RUN.FIRST;

  return closes ? CHAT_RUN.LAST : CHAT_RUN.MIDDLE;
}

export function ChatBubble({
  side,
  run,
  avatar,
  beside,
  contextMenu,
  children,
}: {
  side: ChatSide;
  run: ChatRun;
  contextMenu?: ContextMenuProps | undefined;
  avatar?: ReactNode;
  beside?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={`ui-chat-bubble-row flex w-full min-w-0 items-center gap-ui-4 ${SIDE_FLOW[side]}`}
      data-side={side}
      data-run={run}
    >
      {avatar === undefined ? null : (
        <span
          className={`ui-chat-bubble-avatar inline-flex w-chat-avatar flex-none justify-center self-end ${AVATAR_SHOWN[run] ? "" : "invisible"}`}
        >
          {avatar}
        </span>
      )}
      <div className="ui-chat-bubble-hold relative flex min-w-0 max-w-full">
        <div
          className={`ui-chat-bubble min-w-0 max-w-full overflow-clip rounded-ui-12 px-list-inset py-row-inset text-body leading-reading text-foreground [overflow-clip-margin:var(--ui-focus-ring-room)] bg-fill-strong ${REPLAY_PRIVATE} ${RUN_CORNERS[side][run]}`}
          {...withContextMenu<HTMLDivElement>(yieldingToInner(contextMenu), {})}
        >
          {children}
        </div>
        {beside === undefined || beside === null ? null : (
          <div
            className={`ui-chat-bubble-beside absolute top-1/2 flex w-max -translate-y-1/2 items-center gap-ui-4 ${SIDE_FLOW[side]} ${BESIDE_PLACE[side]}`}
          >
            {beside}
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatAside({
  inset,
  children,
}: {
  inset: MessageLineInset;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className={`ui-chat-aside min-w-0 max-w-full ${OPENING_INSET[inset]}`}>{children}</div>
  );
}
