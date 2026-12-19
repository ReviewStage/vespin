import { ENTITY_KIND } from "@repo/features/entity-kind";
import { type ExperimentChoices, HOST_CAPABILITY, type HostCapability } from "@repo/settings";
import {
  SETTINGS_DEVICE_GROUP_HEADING,
  SETTINGS_PAGE_GROUP,
  SETTINGS_PAGE_GROUP_HEADING,
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  type SettingsPageGroup,
  type SettingsView,
} from "@repo/settings/settings-views";
import { DisplayIcon, KeyboardIcon, LaptopIcon, PlugIcon, ProductMark } from "@repo/ui";
import {
  ChartColumnIcon,
  CloudCogIcon,
  CreditCardIcon,
  FlaskConicalIcon,
  GLYPH,
  InfoIcon,
  SlidersHorizontalIcon,
} from "@repo/ui/icons";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { settingsPageShown } from "./settings-rows.js";

interface SettingsPage {
  readonly title: string;
  readonly icon: React.JSX.Element;
}

const SETTINGS_PAGE_ICON = {
  [SETTINGS_VIEW.ACCOUNT]: <GLYPH.PERSON />,
  [SETTINGS_VIEW.PREFERENCES]: <SlidersHorizontalIcon />,
  [SETTINGS_VIEW.GIT]: <GLYPH.BRANCH />,
  [SETTINGS_VIEW.WORKSPACE]: <GLYPH.PEOPLE />,
  [SETTINGS_VIEW.USAGE]: <ChartColumnIcon />,
  [SETTINGS_VIEW.BILLING]: <CreditCardIcon />,
  [SETTINGS_VIEW.ENVIRONMENT]: <CloudCogIcon />,
  [SETTINGS_VIEW.AGENTS]: <GLYPH.AGENT />,
  [SETTINGS_VIEW.HOSTS]: <GLYPH.HOST />,
  [SETTINGS_VIEW.MACHINES]: <EntityGlyph kind={ENTITY_KIND.MACHINE} />,
  [SETTINGS_VIEW.CONNECTED_ACCOUNTS]: <PlugIcon />,
  [SETTINGS_VIEW.MCP]: <ProductMark small glyph />,
  [SETTINGS_VIEW.SKILLS]: <GLYPH.SKILL />,
  [SETTINGS_VIEW.MEMORY]: <GLYPH.MEMORY />,
  [SETTINGS_VIEW.APPEARANCE]: <DisplayIcon />,
  [SETTINGS_VIEW.THIS_MAC]: <LaptopIcon />,
  [SETTINGS_VIEW.EXPERIMENTAL]: <FlaskConicalIcon />,
  [SETTINGS_VIEW.ABOUT]: <InfoIcon />,
  [SETTINGS_VIEW.SHORTCUTS]: <KeyboardIcon />,
} satisfies Record<SettingsView, React.JSX.Element>;

export function settingsPageOf(view: SettingsView): SettingsPage {
  return { title: SETTINGS_PAGE_TITLE[view], icon: SETTINGS_PAGE_ICON[view] };
}

export function shownSettingsPageGroups(
  capabilities: readonly HostCapability[],
  experiments: ExperimentChoices,
  billing: boolean,
): readonly { readonly group: SettingsPageGroup; readonly pages: readonly SettingsView[] }[] {
  return SETTINGS_PAGE_GROUPS.map(({ group, pages }) => ({
    group,
    pages: pages.filter((page) => settingsPageShown(page, capabilities, experiments, billing)),
  })).filter(({ pages }) => pages.length > 0);
}

export function settingsGroupHeadingOf(
  group: SettingsPageGroup,
  capabilities: readonly HostCapability[],
): string | undefined {
  if (
    group === SETTINGS_PAGE_GROUP.THIS_MAC &&
    !capabilities.includes(HOST_CAPABILITY.DESKTOP_APP)
  ) {
    return SETTINGS_DEVICE_GROUP_HEADING;
  }

  return SETTINGS_PAGE_GROUP_HEADING[group];
}
