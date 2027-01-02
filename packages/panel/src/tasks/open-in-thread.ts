import { createContext, useContext, useMemo } from "react";
import { QuoteHolder } from "./message-preview-read.js";

interface MediaPlace {
  readonly messageId: string | undefined;
  readonly id: string;
}

export interface ViewedMedia extends MediaPlace {
  readonly withComments: boolean;
}

export const ThreadGalleryContext = createContext<((viewed: ViewedMedia) => boolean) | undefined>(
  undefined,
);

export const AskingMessage = createContext<string | undefined>(undefined);

export function mediaAt(
  media: readonly { readonly messageId: string; readonly id: string }[],
  { messageId, id }: MediaPlace,
): number {
  const exact = media.findIndex((each) => each.messageId === messageId && each.id === id);

  return exact >= 0 ? exact : media.findLastIndex((each) => each.id === id);
}

export function useOpenInThread(): (id: string | undefined, withComments: boolean) => boolean {
  const open = useContext(ThreadGalleryContext);
  const asking = useContext(AskingMessage);
  const messageId = useContext(QuoteHolder)?.messageId ?? asking;

  return useMemo(
    () => (id, withComments) =>
      id !== undefined && open?.({ messageId, id, withComments }) === true,
    [open, messageId],
  );
}
