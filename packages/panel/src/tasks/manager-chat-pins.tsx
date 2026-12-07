import { LIVE_READ } from "@repo/features/live-wire";
import {
  isChatPinned,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  withPinPress,
} from "@repo/features/manager-chat-live";
import { CHAT_PIN_WORDS } from "@repo/features/manager-chat-view";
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
import { chatMessageHeld, withChatMessagesDrawn } from "./manager-chat-drawn.js";

export type ChatPin = (messageId: string, pinned: boolean) => void;

function withPinsListed(
  state: AppStateSnapshot,
  agentId: string,
  press: ManagerChatPinPress,
): AppStateSnapshot {
  const lists = state[LIVE_READ.MANAGER_CHAT_PINS];
  const held = lists[agentId];
  const listed = held?.rows;

  if (held === undefined || listed === undefined) return state;
  const message = chatMessageHeld(state, agentId, press.messageId);
  const standing = listed.messages.some((each) => each.id === press.messageId);

  if (press.pinned && (standing || message === undefined)) return state;
  const rest = listed.messages.filter((each) => each.id !== press.messageId);

  const messages =
    press.pinned && message !== undefined ? [...withPinPress([message], press), ...rest] : rest;

  return {
    ...state,
    [LIVE_READ.MANAGER_CHAT_PINS]: { ...lists, [agentId]: { ...held, rows: { messages } } },
  };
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
        (state) =>
          withPinsListed(
            withChatMessagesDrawn(state, agentId, (messages) => withPinPress(messages, press)),
            agentId,
            press,
          ),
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
