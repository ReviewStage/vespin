import { SETTING_SECTION, SETTINGS_PAGE } from "@repo/settings";
import { TOUCH_GIT_FIELDS } from "@repo/settings/settings-views";

import { GitHubWakesSection } from "../../../github-wakes-section.js";
import {
  SCHEMA_SECTION_LOOK,
  type SchemaScreenSection,
  SchemaSettingsScreen,
} from "../../../schema-settings-screen.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const GIT_SECTIONS: readonly SchemaScreenSection[] = [
  {
    page: SETTINGS_PAGE.GIT,
    section: SETTING_SECTION.MAIN,
    title: undefined,
    fields: TOUCH_GIT_FIELDS,
    look: SCHEMA_SECTION_LOOK.ROW_EACH,
  },
];

export default function GitScreen() {
  return (
    <SchemaSettingsScreen sections={GIT_SECTIONS}>
      <GitHubWakesSection />
    </SchemaSettingsScreen>
  );
}
