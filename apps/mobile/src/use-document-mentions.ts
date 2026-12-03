import type { CaretAtWord, DocumentFieldHandle, DocumentPageMentions } from "@repo/ui-native";
import { type RefObject, useState } from "react";
import { useMentionOffer } from "./use-mention-offer.js";

export interface DocumentMentions {
  readonly mentions: DocumentPageMentions | undefined;
  readonly onAtWord: (word: CaretAtWord | undefined) => void;
}

export function useDocumentMentions(
  place: Parameters<typeof useMentionOffer>[0],
  field: RefObject<DocumentFieldHandle | null>,
  listening = true,
): DocumentMentions {
  const [atWord, setAtWord] = useState<CaretAtWord | undefined>(undefined);

  if (!listening && atWord !== undefined) setAtWord(undefined);

  const offered = useMentionOffer(place, {
    word: listening ? atWord : undefined,
    pick: (pill) => field.current?.pick(pill),
    rewrite: (words) => field.current?.rewrite(words),
  });

  return {
    mentions:
      offered === undefined
        ? undefined
        : {
            groups: offered.groups,
            empty: offered.empty,
            crumb: offered.crumb,
            onPick: offered.pick,
          },
    onAtWord: setAtWord,
  };
}
