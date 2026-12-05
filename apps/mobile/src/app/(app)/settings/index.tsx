import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { searchTokens } from "@repo/features/search-tokens";
import { SOCIAL_PROVIDER_LABEL } from "@repo/features/sign-in-provider";
import { noResultsForWords } from "@repo/features/words";
import { SETTINGS_VIEW, type SettingsView } from "@repo/settings/settings-views";
import {
  AccountRow,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  PUSH_ROW_GOES,
  PushRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import {
  phonePage,
  phonePageTitle,
  useFoundSettingsPages,
  useNotificationsDetail,
} from "../../../settings-pages.js";
import { useSurfaceOpen } from "../../../surface-open.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const SEARCH_WORDS = { PLACEHOLDER: "Search settings" } as const;

export default function SettingsScreen() {
  const router = useRouter();
  useSurfaceOpen(PRODUCT_SURFACE.SETTINGS);
  const [query, setQuery] = useState("");
  const tokens = searchTokens(query);
  const { groups, signedIn } = useFoundSettingsPages(tokens, true);
  const notificationsDetail = useNotificationsDetail();

  const row = (view: SettingsView) => {
    const page = phonePage(view);

    if (page === undefined) return null;
    const open = () => router.push(page.route);

    if (view === SETTINGS_VIEW.ACCOUNT && signedIn !== undefined && tokens.length === 0) {
      return (
        <AccountRow
          key={view}
          name={signedIn.name ?? signedIn.email}
          email={signedIn.email}
          picture={signedIn.pictureUrl}
          detail={`Signed in with ${SOCIAL_PROVIDER_LABEL[signedIn.provider]}`}
          onPress={open}
        />
      );
    }

    return (
      <PushRow
        key={view}
        symbol={page.symbol}
        label={phonePageTitle(view, page)}
        detail={view === SETTINGS_VIEW.THIS_MAC ? notificationsDetail : undefined}
        goes={PUSH_ROW_GOES.PAGE}
        onPress={open}
        testId={page.testId}
      />
    );
  };

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={SEARCH_WORDS.PLACEHOLDER}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={"Done"}
          onPress={() => router.back()}
        >
          {"Done"}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {groups.length === 0 ? (
          <EmptyState title={noResultsForWords(query)} symbol={GLYPH.SEARCH} />
        ) : (
          <SettingsForm>
            {groups.map(({ group, heading, pages }) => (
              <ListSection key={group} title={heading}>
                {pages.map(row)}
              </ListSection>
            ))}
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}
