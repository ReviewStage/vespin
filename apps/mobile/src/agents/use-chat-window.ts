import {
  CHAT_WINDOW_WHOLE,
  chatWindowCovering,
  chatWindowFloor,
  chatWindowOf,
} from "@repo/features/manager-chat-window";
import type { AppManagerChat } from "@repo/host/app-state";
import type { OlderPages } from "@repo/ui-native";
import { useCallback, useMemo, useState } from "react";

export interface ChatWindow {
  readonly chat: AppManagerChat | undefined;
  readonly older: OlderPages | undefined;
}

interface HeldFloor {
  readonly agentId: string;
  readonly floor: number | undefined;
}

function openingFloor(messages: AppManagerChat["messages"] | undefined): number | undefined {
  return messages === undefined || messages.length === 0
    ? undefined
    : chatWindowFloor(messages, undefined);
}

export function useChatWindow(
  agentId: string,
  held: AppManagerChat | undefined,
  older: OlderPages | undefined,
  covering: readonly (string | undefined)[],
): ChatWindow {
  const messages = held?.messages;

  const [kept, setKept] = useState<HeldFloor>(() => ({ agentId, floor: openingFloor(messages) }));
  const keptFloor = kept.agentId === agentId ? kept.floor : undefined;

  const opening = keptFloor === undefined ? openingFloor(messages) : undefined;

  const floor = keptFloor ?? opening;
  const setFloor = useCallback((to: number) => setKept({ agentId, floor: to }), [agentId]);

  if (opening !== undefined) setFloor(opening);

  const reach =
    messages === undefined || floor === undefined
      ? CHAT_WINDOW_WHOLE
      : chatWindowCovering(messages, floor, covering);

  const windowed = useMemo(
    () => (held === undefined ? undefined : chatWindowOf(held, reach)),
    [held, reach],
  );

  const shownOlder = useMemo((): OlderPages | undefined => {
    if (windowed?.more === true) {
      const reveal = () =>
        setFloor(messages === undefined ? CHAT_WINDOW_WHOLE : chatWindowFloor(messages, reach));

      return { reading: false, failed: false, onRead: reveal, onRetry: reveal };
    }

    if (older === undefined) return undefined;

    return {
      ...older,
      onRead: () => {
        setFloor(CHAT_WINDOW_WHOLE);
        older.onRead();
      },
    };
  }, [windowed?.more, messages, reach, older, setFloor]);

  return { chat: windowed?.chat, older: shownOlder };
}
