import { type MarkdownSelection, selectedMarkdown } from "@repo/features/selected-markdown";
import { requireNativeView } from "expo";
import { type ComponentType, type ReactElement, type ReactNode, useId } from "react";
import type { NativeSyntheticEvent } from "react-native";
import { useCopyWords } from "./held-menu.js";
import { useRecycledRow } from "./recycled-row.js";

interface NativeMessageWordsProps {
  readonly row: string;
  readonly markdown: string;
  readonly onCopyMarkdown: (
    event: NativeSyntheticEvent<{ readonly parts: readonly MarkdownSelection[] }>,
  ) => void;
  readonly children: ReactNode;
}

const NativeMessageWords: ComponentType<NativeMessageWordsProps> =
  requireNativeView<NativeMessageWordsProps>("NativeInteractions", "MessageWordsView");

export function MessageWords({
  words,
  message,
  children,
}: {
  readonly words: string;
  readonly message?: string | undefined;
  readonly children: ReactElement;
}) {
  const own = useId();
  const row = useRecycledRow() ?? own;
  const copyWords = useCopyWords();

  return (
    <NativeMessageWords
      row={message === undefined ? row : `${row}:${message}`}
      markdown={words}
      onCopyMarkdown={({ nativeEvent }) =>
        copyWords?.(nativeEvent.parts.map(selectedMarkdown).join("\n\n"))
      }
    >
      {children}
    </NativeMessageWords>
  );
}
