import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LINK_PAGE, REPOSITORY_PAGE } from "@repo/features/link-home";
import { CONTACT_MAILTO } from "@repo/host/contract";
import { SETTING_SECTION, SETTINGS_PAGE } from "@repo/settings";
import { TOUCH_ABOUT_FIELDS } from "@repo/settings/settings-views";
import { GLYPH, ListSection, PUSH_ROW_GOES, PushRow, useColors, ValueRow } from "@repo/ui-native";
import { useRouter } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { buildWords } from "../../../build-words.js";
import { openInSafari } from "../../../open-link.js";
import {
  SCHEMA_SECTION_LOOK,
  type SchemaScreenSection,
  SchemaSettingsScreen,
} from "../../../schema-settings-screen.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const ABOUT_WORDS = {
  VERSION: "Version",
  WHATS_NEW: "What's new",
  HELP: "Help",
  EMAIL: "Email us",
  STAR: "Star on GitHub",
} as const;

const ABOUT_SECTIONS: readonly SchemaScreenSection[] = [
  {
    page: SETTINGS_PAGE.ABOUT,
    section: SETTING_SECTION.DEVELOPER,
    title: undefined,
    fields: TOUCH_ABOUT_FIELDS,
    look: SCHEMA_SECTION_LOOK.GROUPED,
    symbol: GLYPH.DEVELOPER,
  },
];

function openInSheet(address: string, tint: string): void {
  openBrowserAsync(address, { controlsColor: tint }).catch((cause: unknown) =>
    console.error("The page did not open.", cause),
  );
}

export default function AboutScreen() {
  const colors = useColors();
  const router = useRouter();

  return (
    <SchemaSettingsScreen
      sections={ABOUT_SECTIONS}
      top={
        <>
          <ListSection>
            <ValueRow label={ABOUT_WORDS.VERSION} value={buildWords()} />
            <PushRow
              symbol={GLYPH.WHATS_NEW}
              label={ABOUT_WORDS.WHATS_NEW}
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSheet(LINK_PAGE.CHANGELOG, colors.TEXT)}
            />
            <PushRow
              symbol={GLYPH.HELP}
              label={ABOUT_WORDS.HELP}
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSheet(LINK_PAGE.DOCS, colors.TEXT)}
            />
          </ListSection>
          <ListSection>
            <PushRow
              symbol={GLYPH.FEEDBACK}
              label={FEEDBACK_WORDS.TITLE}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.FEEDBACK)}
            />
            <PushRow
              symbol={GLYPH.EMAIL}
              label={ABOUT_WORDS.EMAIL}
              goes={PUSH_ROW_GOES.OUT}
              onPress={() => openInSafari(CONTACT_MAILTO)}
            />
            <PushRow
              provider={INTEGRATION_PROVIDER.GITHUB}
              label={ABOUT_WORDS.STAR}
              goes={PUSH_ROW_GOES.STAR}
              onPress={() => openInSafari(REPOSITORY_PAGE)}
            />
          </ListSection>
        </>
      }
    />
  );
}
