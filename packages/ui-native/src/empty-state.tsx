import { ContentUnavailableView, ProgressView, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  foregroundStyle,
  frame,
  multilineTextAlignment,
  opacity,
  padding,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import { VERB } from "@repo/features/words";
import { useAccessibilitySize } from "./accessibility.js";
import { BUTTON_LOOK, Button, type ButtonLook } from "./button.js";
import { font } from "./font.js";
import { type Glyph, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { useLoadingGraceOver } from "./loading-grace.js";
import { emptyStateWords, useServiceReached } from "./offline-read-model.js";
import { usePlaceholderDrawn } from "./placeholder-scope.js";
import { SCROLL_BAR, Scroll, useInsidePageScroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";

export const TRY_AGAIN_WORDS = VERB.TRY_AGAIN;

type EmptyStateAct =
  | {
      readonly action?:
        | { readonly label: string; readonly onPress: () => void; readonly look?: ButtonLook }
        | undefined;
      readonly retry?: undefined;
    }
  | {
      readonly action?: undefined;
      readonly retry: () => void;
    };

export type EmptyStateProps = EmptyStateAct & {
  readonly title: string;
  readonly symbol: Glyph;
  readonly description?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly readFailed?: boolean | undefined;
};

function LoadingState({ title }: { readonly title: string }) {
  const colors = useColors();
  const over = useLoadingGraceOver();
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SPINNER, over);

  return (
    <ProgressView
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
        tint(colors.TEXT_MUTED),
        accessibilityLabel(title),
        opacity(over ? 1 : 0),
      ]}
    />
  );
}

export function EmptyState({
  title,
  symbol,
  description,
  action: given,
  retry,
  loading = false,
  readFailed = false,
}: EmptyStateProps) {
  const colors = useColors();
  const large = useAccessibilitySize();
  const reached = useServiceReached();
  const inside = useInsidePageScroll();

  if (loading) return <LoadingState title={title} />;

  const said = emptyStateWords({ title, symbol, description }, readFailed, reached);
  const image = glyphImage(said.symbol);

  const action = !said.acts
    ? undefined
    : retry === undefined
      ? given
      : {
          label: TRY_AGAIN_WORDS,
          onPress: () => {
            buzz(BUZZ.LIGHT);
            retry();
          },
          look: BUTTON_LOOK.BORDERED,
        };

  const view = (
    <ContentUnavailableView
      title={said.title}
      {...("assetName" in image ? { image: image.assetName } : { systemImage: image.systemName })}
      description={said.description ?? ""}
      primaryColor={colors.TEXT}
      secondaryColor={colors.TEXT_MUTED}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
      ]}
      actions={
        action === undefined ? undefined : (
          <Button
            label={action.label}
            onPress={action.onPress}
            look={action.look ?? BUTTON_LOOK.PROMINENT}
          />
        )
      }
    />
  );

  return large ? (
    <Scroll
      bar={inside ? SCROLL_BAR.APART : SCROLL_BAR.FOLLOWS}
      modifiers={[scrollDismissesKeyboard("immediately")]}
    >
      {view}
    </Scroll>
  ) : (
    view
  );
}

export function NoSelection({ title }: { readonly title: string }) {
  const colors = useColors();

  return (
    <VStack
      key={title}
      modifiers={[
        padding({ all: SPACE.S6 }),
        frame({ maxWidth: Number.POSITIVE_INFINITY, maxHeight: Number.POSITIVE_INFINITY }),
      ]}
    >
      <Text
        modifiers={[
          font({ textStyle: "title3" }),
          foregroundStyle(colors.TEXT_MUTED),
          multilineTextAlignment("center"),
        ]}
      >
        {title}
      </Text>
    </VStack>
  );
}
