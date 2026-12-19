import { SETTING_SECTION, SETTINGS_PAGE } from "@repo/settings";
import { PREFERENCES_SECTION_HEAD, TOUCH_PREFERENCE_FIELDS } from "@repo/settings/settings-views";
import {
  SCHEMA_SECTION_LOOK,
  type SchemaScreenSection,
  SchemaSettingsScreen,
} from "../../../schema-settings-screen.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const PREFERENCES_SECTIONS: readonly SchemaScreenSection[] = [
  {
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    title: PREFERENCES_SECTION_HEAD[SETTING_SECTION.GENERAL],
    fields: TOUCH_PREFERENCE_FIELDS[SETTING_SECTION.GENERAL],
    look: SCHEMA_SECTION_LOOK.GROUPED,
  },
  {
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.AGENTS,
    title: PREFERENCES_SECTION_HEAD[SETTING_SECTION.AGENTS],
    fields: TOUCH_PREFERENCE_FIELDS[SETTING_SECTION.AGENTS],
    look: SCHEMA_SECTION_LOOK.ROW_EACH,
  },
];

export default function PreferencesScreen() {
  return <SchemaSettingsScreen sections={PREFERENCES_SECTIONS} />;
}
