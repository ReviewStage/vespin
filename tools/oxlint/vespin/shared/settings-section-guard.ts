import { repositoryPathOf } from "./repository-path.ts";

const SETTINGS_PAGES = "packages/panel/src/settings/";

export const SETTINGS_SECTION = "SettingsSection";

export const SECTION_HEAD = "settingsSectionHead";

export const HEAD_PROP = "title";

export const ANCHOR_PROP = "anchor";

export function isSettingsPage(filename: string): boolean {
  return repositoryPathOf(filename).startsWith(SETTINGS_PAGES);
}
