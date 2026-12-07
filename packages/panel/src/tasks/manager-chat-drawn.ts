import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { threadsWithMessages } from "@repo/features/manager-threads-live";
import type { AppStateSnapshot } from "@repo/host/app-state";

type MessagesStep = <Message extends ManagerChatLiveMessage>(
  messages: readonly Message[],
) => readonly Message[];

function withChatDrawn(
  state: AppStateSnapshot,
  agentId: string,
  step: MessagesStep,
): AppStateSnapshot {
  const chats = state[LIVE_READ.MANAGER_CHAT];
  const held = chats[agentId];
  const chat = held?.rows;

  if (held === undefined || chat === undefined) return state;
  const messages = step(chat.messages);

  if (messages === chat.messages) return state;

  return {
    ...state,
    [LIVE_READ.MANAGER_CHAT]: { ...chats, [agentId]: { ...held, rows: { ...chat, messages } } },
  };
}

function withThreadPagesDrawn(
  state: AppStateSnapshot,
  agentId: string,
  step: MessagesStep,
): AppStateSnapshot {
  const all = state[LIVE_READ.MANAGER_CHAT_THREAD];
  const roots = all[agentId];

  if (roots === undefined) return state;
  let changed = false;

  const drawn = Object.fromEntries(
    Object.entries(roots).map(([root, read]) => {
      const thread = read.rows;

      if (thread === undefined) return [root, read];
      const messages = step(thread.messages);
      const stands = thread.root === undefined ? undefined : step([thread.root])[0];

      if (messages === thread.messages && stands === thread.root) return [root, read];
      changed = true;

      return [
        root,
        {
          ...read,
          rows: { ...thread, messages, ...(stands === undefined ? undefined : { root: stands }) },
        },
      ];
    }),
  );

  return changed
    ? { ...state, [LIVE_READ.MANAGER_CHAT_THREAD]: { ...all, [agentId]: drawn } }
    : state;
}

function withFeedDrawn(
  state: AppStateSnapshot,
  agentId: string,
  step: MessagesStep,
): AppStateSnapshot {
  const held = state[LIVE_READ.MANAGER_THREADS];
  let changed = false;

  const drawn = Object.fromEntries(
    Object.entries(held).map(([account, read]) => {
      const page = read.rows;

      if (page === undefined) return [account, read];
      const laid = threadsWithMessages(page, agentId, step);

      if (laid === page) return [account, read];
      changed = true;

      return [account, { ...read, rows: laid }];
    }),
  );

  return changed ? { ...state, [LIVE_READ.MANAGER_THREADS]: drawn } : state;
}

function withPinsDrawn(
  state: AppStateSnapshot,
  agentId: string,
  step: MessagesStep,
): AppStateSnapshot {
  const lists = state[LIVE_READ.MANAGER_CHAT_PINS];
  const held = lists[agentId];
  const listed = held?.rows;

  if (held === undefined || listed === undefined) return state;
  const messages = step(listed.messages);

  if (messages === listed.messages) return state;

  return {
    ...state,
    [LIVE_READ.MANAGER_CHAT_PINS]: { ...lists, [agentId]: { ...held, rows: { messages } } },
  };
}

export function chatMessageHeld(
  state: AppStateSnapshot,
  agentId: string,
  messageId: string,
): ManagerChatLiveMessage | undefined {
  const fromChat = state[LIVE_READ.MANAGER_CHAT][agentId]?.rows?.messages.find(
    (each) => each.id === messageId,
  );

  if (fromChat !== undefined) return fromChat;

  for (const read of Object.values(state[LIVE_READ.MANAGER_CHAT_THREAD][agentId] ?? {})) {
    const thread = read.rows;

    const found = [
      ...(thread?.messages ?? []),
      ...(thread?.root === undefined ? [] : [thread.root]),
    ].find((each) => each.id === messageId);

    if (found !== undefined) return found;
  }

  return undefined;
}

export function withChatMessagesDrawn(
  state: AppStateSnapshot,
  agentId: string,
  step: MessagesStep,
): AppStateSnapshot {
  const drawn = withFeedDrawn(
    withThreadPagesDrawn(withChatDrawn(state, agentId, step), agentId, step),
    agentId,
    step,
  );

  return withPinsDrawn(drawn, agentId, step);
}
