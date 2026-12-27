import { SHARE_PAGE_WORDS } from "@repo/features/ios-share-page-model";
import { GLYPH, glyphSymbol, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { useMemo } from "react";
import type { SharePageBarProps } from "./share-page.js";

export function StackShareBar({ title, hidden, onBack, onCancel }: SharePageBarProps) {
  const colors = useColors();

  const options = useMemo(
    () => ({
      headerShown: !hidden,
      title,
      headerTintColor: colors.TEXT,
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND },
    }),
    [colors, title, hidden],
  );

  const lead =
    onBack === undefined
      ? { glyph: GLYPH.CLOSE, words: SHARE_PAGE_WORDS.CANCEL, onPress: onCancel }
      : { glyph: GLYPH.BACK, words: SHARE_PAGE_WORDS.BACK, onPress: onBack };

  return (
    <>
      <Stack.Screen options={options} />
      {hidden ? null : (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon={glyphSymbol(lead.glyph)}
            accessibilityLabel={lead.words}
            onPress={lead.onPress}
          >
            {lead.words}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
    </>
  );
}
