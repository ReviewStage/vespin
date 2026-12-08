import {
  isChatPinned,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  withPinPress,
} from "@repo/features/manager-chat-live";
import { CHAT_PIN_WORDS } from "@repo/features/manager-chat-view";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { OneLine, STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback } from "react";
import { pressMutation } from "../act-mutations.js";
import { ActorRef } from "../actor-ref.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { showToast } from "../toast.js";
import { drawAhead } from "../use-app-state.js";
import { withChatMessagesDrawn } from "./manager-chat-drawn.js";

export type ChatPin = (messageId: string, pinned: boolean) => void;

function useOwnName(): string | undefined {
  const { members, readerId } = useMemberDirectory();

  return members?.find((member) => member.userId === readerId)?.name;
}

function useOwnId(): string | undefined {
  return useMemberDirectory().readerId;
}

export function useChatPin(agentId: string): ChatPin {
  const client = useQueryClient();
  const ownName = useOwnName();
  const ownId = useOwnId();
  const { mutateAsync: pin } = useMutation(pressMutation(ACT_KIND.AGENTS_CHAT_PIN));

  return useCallback(
    (messageId: string, pinned: boolean) => {
      const { promise: settled, resolve } = Promise.withResolvers<void>();

      const press: ManagerChatPinPress = {
        messageId,
        pinned,
        pinnedAt: Date.now(),
        pinnedByName: ownName ?? null,
        pinnedById: ownId ?? null,
      };

      drawAhead(
        client,
        (state) =>
          withChatMessagesDrawn(state, agentId, (messages) => withPinPress(messages, press)),
        settled,
      );

      const asked = {
        agentId,
        messageId,
        pinned,
        ...(ownName === undefined ? undefined : { pinnedByName: ownName }),
        ...(ownId === undefined ? undefined : { pinnedById: ownId }),
      };

      pin(asked).then(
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
    [agentId, client, ownId, ownName, pin],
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

function PinnedByChip({ userId, name }: { userId: string; name: string }): ReactNode {
  return <ActorRef actor={usePerson({ userId, name })} chip />;
}

export function chatPinnedBy(
  message: Pick<ManagerChatLiveMessage, "pinnedByName" | "pinnedById">,
): ReactNode {
  const { pinnedByName: name, pinnedById: userId } = message;

  if (name === null || name === undefined || name === "") return undefined;

  return userId === null || userId === undefined ? (
    <OneLine>{name}</OneLine>
  ) : (
    <PinnedByChip userId={userId} name={name} />
  );
}
