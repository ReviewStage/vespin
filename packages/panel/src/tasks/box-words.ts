import { useSelector } from "@tanstack/react-store";
import { useRef, useState } from "react";

export interface BoxWords {
  readonly get: () => string;
  readonly subscribe: (listener: (words: string) => void) => { readonly unsubscribe: () => void };
}

const NEVER_HEARD = { unsubscribe: () => undefined };

export function useWordsOf<Selected>(
  words: BoxWords,
  select: (words: string) => Selected,
  same?: (one: Selected, other: Selected) => boolean,
): Selected {
  return useSelector(words, select, same === undefined ? undefined : { compare: same });
}

export function useHandedWords(handed: string): BoxWords {
  const latest = useRef(handed);
  latest.current = handed;

  const [words] = useState<BoxWords>(() => ({
    get: () => latest.current,
    subscribe: () => NEVER_HEARD,
  }));

  return words;
}
