import { BAR_TITLE, GLYPH, glyphSymbol, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { useMemo } from "react";

const WORDS = {
  CANCEL: "Cancel",
} as const;

export function SheetBar({
  title,
  act,
  ground,
  onCancel,
}: {
  readonly title: string;
  readonly act?: {
    readonly words: string;
    readonly disabled: boolean;
    readonly onPress: () => void;
  };
  readonly ground?: string | undefined;
  readonly onCancel: () => void;
}) {
  const colors = useColors();

  const options = useMemo(
    () => ({
      headerShown: true,
      title,
      headerTintColor: colors.TEXT,
      headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
      headerShadowVisible: false,
      contentStyle: { backgroundColor: ground ?? colors.GROUPED },
    }),
    [title, ground, colors],
  );

  return (
    <>
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={onCancel}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      {act === undefined ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            variant="prominent"
            tintColor={colors.ACCENT}
            disabled={act.disabled}
            onPress={act.onPress}
          >
            {act.words}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
    </>
  );
}
