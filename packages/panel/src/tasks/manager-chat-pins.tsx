import { LIVE_READ } from "@repo/features/live-wire";
import {
  isChatPinned,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  withPinPress,
} from "@repo/features/manager-chat-live";
import { CHAT_PIN_WORDS } from "@repo/features/manager-chat-view";
import { threadsWithMessages } from "@repo/features/manager-threads-live";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { pressMutation } from "../act-mutations.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { drawAhead } from "../use-app-state.js";

export type ChatPin = (messageId: string, pinned: boolean) => void;

function withChatPinned(
  state: AppStateSnapshot,
  agentId: string,
  press: ManagerChatPinPress,
): AppStateSnapshot {
  const chats = state[LIVE_READ.MANAGER_CHAT];
  const held = chats[agentId];
  const chat = held?.rows;

  if (held === undefined || chat === undefined) return state;
  const messages = withPinPress(chat.messages, press);

  if (messages === chat.messages) return state;

  return {
    ...state,
    [LIVE_READ.MANAGER_CHAT]: { ...chats, [agentId]: { ...held, rows: { ...chat, messages } } },
  };
}

function withThreadsPinned(
  state: AppStateSnapshot,
  agentId: string,
  press: ManagerChatPinPress,
): AppStateSnapshot {
  const held = state[LIVE_READ.MANAGER_THREADS];
  let changed = false;

  const drawn = Object.fromEntries(
    Object.entries(held).map(([account, read]) => {
      const page = read.rows;

      if (page === undefined) return [account, read];

      const laid = threadsWithMessages(page, agentId, (messages) => withPinPress(messages, press));

      if (laid === page) return [account, read];
      changed = true;

      return [account, { ...read, rows: laid }];
    }),
  );

  return changed ? { ...state, [LIVE_READ.MANAGER_THREADS]: drawn } : state;
}

function useOwnName(): string | undefined {
  const { members, readerId } = useMemberDirectory();

  return members?.find((member) => member.userId === readerId)?.name;
}

export function useChatPin(agentId: string): ChatPin {
  const client = useQueryClient();
  const ownName = useOwnName();
  const { mutateAsync: pin } = useMutation(pressMutation(ACT_KIND.AGENTS_CHAT_PIN));

  return useCallback(
    (messageId: string, pinned: boolean) => {
      const { promise: settled, resolve } = Promise.withResolvers<void>();

      const press: ManagerChatPinPress = {
        messageId,
        pinned,
        pinnedAt: Date.now(),
        pinnedByName: ownName ?? null,
      };

      drawAhead(
        client,
        (state) => withThreadsPinned(withChatPinned(state, agentId, press), agentId, press),
        settled,
      );

      const asked = { agentId, messageId, pinned };

      pin(ownName === undefined ? asked : { ...asked, pinnedByName: ownName }).then(
        (answer) => {
          if ("failure" in answer) {
            showToast({
              words: pinned ? CHAT_PIN_WORDS.PIN_REFUSED : CHAT_PIN_WORDS.UNPIN_REFUSED,
              tone: STATUS_TONE.DANGER,
              failure: {
                surface: FAILURE_SURFACE.ACT,
                act: ACT_KIND.AGENTS_CHAT_PIN,
                cause: answer,
                about: failureAboutOf({ agentId }),
              },
            });
          }

          resolve();
        },
        () => resolve(),
      );
    },
    [agentId, client, ownName, pin],
  );
}

export function chatPinItem(
  message: Pick<ManagerChatLiveMessage, "id" | "pinnedAt">,
  pin: ChatPin | undefined,
): MenuAction | undefined {
  if (pin === undefined) return undefined;
  const pinned = isChatPinned(message);

  return pinned
    ? {
        label: CHAT_PIN_WORDS.UNPIN,
        icon: <GLYPH.UNPIN aria-hidden="true" />,
        onSelect: () => pin(message.id, false),
      }
    : {
        label: CHAT_PIN_WORDS.PIN,
        icon: <GLYPH.PIN aria-hidden="true" />,
        onSelect: () => pin(message.id, true),
      };
}
