import type { LinkedMessageKey, MessagePreview } from "@repo/features/message-preview-wire";
import { createContext, type ReactNode, useContext } from "react";

export const LINKED_MESSAGE = {
  READING: "reading",
  SHOWN: "shown",
  REFUSED: "refused",
} as const;

export type LinkedMessageRead =
  | { readonly state: typeof LINKED_MESSAGE.READING }
  | { readonly state: typeof LINKED_MESSAGE.REFUSED }
  | { readonly state: typeof LINKED_MESSAGE.SHOWN; readonly preview: MessagePreview };

export interface MessageQuotes {
  readonly live: boolean;
  readonly holder: LinkedMessageKey | undefined;
}

export type UseLinkedMessage = (
  linked: LinkedMessageKey,
  quotes: MessageQuotes,
) => LinkedMessageRead;

const refused: UseLinkedMessage = () => ({ state: LINKED_MESSAGE.REFUSED });

const LinkedMessagesContext = createContext<UseLinkedMessage>(refused);

export function LinkedMessagesProvider({
  useLinked,
  children,
}: {
  readonly useLinked: UseLinkedMessage;
  readonly children: ReactNode;
}) {
  return <LinkedMessagesContext value={useLinked}>{children}</LinkedMessagesContext>;
}

export function useLinkedMessage(
  linked: LinkedMessageKey,
  quotes: MessageQuotes,
): LinkedMessageRead {
  const useLinked = useContext(LinkedMessagesContext);

  return useLinked(linked, quotes);
}
