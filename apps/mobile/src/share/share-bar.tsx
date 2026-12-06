import { SHARE_PAGE_WORDS } from "@repo/features/ios-share-page-model";
import { GLYPH, glyphSymbol, useColors } from "@repo/ui-native";
import { Stack } from "expo-router";
import { useMemo } from "react";
import type { SharePageBarProps } from "./share-page.js";

export function StackShareBar({ onSearch, onCancel }: SharePageBarProps) {
  const colors = useColors();

  const options = useMemo(
    () => ({
      headerShown: true,
      title: SHARE_PAGE_WORDS.TITLE,
      headerTintColor: colors.TEXT,
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND },
    }),
    [colors],
  );

  return (
    <>
      <Stack.Screen options={options}>
        <Stack.SearchBar
          placeholder={SHARE_PAGE_WORDS.SEARCH}
          placement="stacked"
          allowToolbarIntegration={false}
          onChangeText={(event) => onSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => onSearch("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={SHARE_PAGE_WORDS.CANCEL}
          onPress={onCancel}
        >
          {SHARE_PAGE_WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}
