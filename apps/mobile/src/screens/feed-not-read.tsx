import { BUTTON_LOOK, EmptyState, GLYPH, TRY_AGAIN_WORDS } from "@repo/ui-native";

export function FeedNotRead({
  title,
  onRetry,
}: {
  readonly title: string;
  readonly onRetry: () => void;
}) {
  return (
    <EmptyState
      title={title}
      symbol={GLYPH.FAILED}
      readFailed
      action={{ label: TRY_AGAIN_WORDS, onPress: onRetry, look: BUTTON_LOOK.BORDERED }}
    />
  );
}
