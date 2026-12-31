import { type EmojiToneMemory, type EmojiToneOf, emojiToneOf } from "@repo/features/emoji-model";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

interface EmojiTonesKept {
  readonly tones: EmojiToneOf;
  readonly keep: EmojiToneMemory["keep"];
}

const EmojiTonesContext = createContext<EmojiTonesKept>({
  tones: new Map(),
  keep: () => undefined,
});

export function EmojiTonesProvider({
  memory: { kept, keep },
  children,
}: {
  readonly memory: EmojiToneMemory;
  readonly children: ReactNode;
}) {
  const latestKeep = useRef(keep);

  useEffect(() => {
    latestKeep.current = keep;
  });

  const value = useMemo<EmojiTonesKept>(
    () => ({ tones: emojiToneOf(kept), keep: (picked) => latestKeep.current(picked) }),
    [kept],
  );

  return <EmojiTonesContext value={value}>{children}</EmojiTonesContext>;
}

export function useEmojiTones(): EmojiTonesKept {
  return useContext(EmojiTonesContext);
}
