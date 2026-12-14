import type { SetupDestination } from "@repo/features/inbox-wire";
import { SKILL_SETUP_KEY } from "@repo/features/installed-skill-wire";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { effortLabel } from "@repo/features/model-effort";
import { modelLabel } from "@repo/features/model-label";
import { sandboxSizeWords } from "@repo/features/sandbox-size";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Schema } from "effect";
import { HOST_CAPABILITY } from "./capabilities.js";
import {
  EXPERIMENT_SCOPE,
  type Experiment,
  type ExperimentEntry,
  LISTED_EXPERIMENTS,
  NO_EXPERIMENTS,
} from "./experiments.js";
import { APP_SETTING_SCHEMA } from "./schema.js";
import {
  ACCOUNT_PREFERENCE_FIELDS,
  type AccountPreferenceField,
  APP_SETTING_FIELDS,
  type AppSettingField,
} from "./schema-access.js";
import {
  SETTING_TIER,
  SETTINGS_PAGE,
  type SettingOption,
  type SettingsVisibility,
  type SettingTier,
} from "./schema-types.js";
import {
  ANCHORED_SETTING,
  type AnchoredSetting,
  EXPERIMENT_ANCHOR,
  type ManagingRole,
  SETTINGS_SEARCH_ROW,
} from "./settings-anchors.js";
import {
  SETTINGS_SECTION,
  type SettingsLink,
  type SettingsView,
  settingsPageInWorkspace,
  settingsSubNamed,
  settingsViewNamed,
} from "./settings-views.js";
import { SOUND_WHEN } from "./sound-when.js";

export const SETTING_REACH = {
  PREFERENCE: "preference",
  DEVICE: "device",
  ROW: "row",
  INTEGRATION: "integration",
} as const;

type SettingReach = (typeof SETTING_REACH)[keyof typeof SETTING_REACH];

export interface SettingPlace {
  readonly link: SettingsLink;
  readonly anchor: string;
}

export interface TieredSetting {
  readonly key: string;
  readonly label: string;
  readonly tier: SettingTier;
  readonly reach: SettingReach;
  readonly place: SettingPlace;
  readonly role?: ManagingRole;
  readonly options?: readonly SettingOption[];
  readonly handOff?: string;
  readonly experiment?: Experiment;
}

export type SettingValue = string | number | boolean;

const TOGGLE_WORDS = { ON: "On", OFF: "Off" } as const;

const isToggle = Schema.is(Schema.Boolean);

const isCount = Schema.is(Schema.Number);

const EVERY_CLIENT: SettingsVisibility = {
  settings: { experiments: NO_EXPERIMENTS, soundWhen: SOUND_WHEN.ALWAYS },
  accountDrawn: true,
  capabilities: Object.values(HOST_CAPABILITY),
};

const PREFERENCE_FIELDS: ReadonlySet<string> = new Set(ACCOUNT_PREFERENCE_FIELDS);

function schemaLabel(field: AppSettingField): string | undefined {
  const described = [APP_SETTING_SCHEMA[field].describe(() => undefined) ?? []].flat();

  return described[0]?.label;
}

function schemaSetting(field: AppSettingField): readonly TieredSetting[] {
  const entry = APP_SETTING_SCHEMA[field];
  const label = schemaLabel(field);
  const anchor = entry.ids[0];

  const drawn = entry.visible?.(EVERY_CLIENT) ?? true;

  if (entry.tier === undefined || label === undefined || anchor === undefined || !drawn) return [];
  const options = entry.control?.options(EVERY_CLIENT);

  return [
    {
      key: field,
      label,
      tier: entry.tier,
      reach: PREFERENCE_FIELDS.has(field) ? SETTING_REACH.PREFERENCE : SETTING_REACH.DEVICE,
      place: { link: { page: entry.page }, anchor },
      ...(options === undefined ? undefined : { options }),
    },
  ];
}

function anchoredSetting([key, row]: readonly [string, AnchoredSetting]): TieredSetting {
  const anchor = row.anchor ?? key;
  const section = Object.values(SETTINGS_SECTION).find((each) => each === anchor);

  return {
    key,
    label: row.label,
    tier: row.tier,
    reach: SETTING_REACH.ROW,
    place: {
      link: { page: row.page, ...(section === undefined ? undefined : { section }) },
      anchor,
    },
    ...(row.role === undefined ? undefined : { role: row.role }),
    ...(row.handOff === undefined ? undefined : { handOff: row.handOff }),
  };
}

function experimentSetting(entry: ExperimentEntry): TieredSetting {
  const anchor = EXPERIMENT_ANCHOR[entry.key];

  return {
    key: anchor,
    label: entry.name,
    tier: SETTING_TIER.ASK,
    reach: SETTING_REACH.ROW,
    place: { link: { page: SETTINGS_PAGE.EXPERIMENTAL }, anchor },
    ...(entry.scope === EXPERIMENT_SCOPE.WORKSPACE ? { role: WORKSPACE_ROLE.ADMIN } : undefined),
    experiment: entry.key,
  };
}

function integrationSetting(provider: IntegrationProvider): TieredSetting {
  return {
    key: provider,
    label: INTEGRATION_NAME[provider],
    tier: SETTING_TIER.CLICK_ELSEWHERE,
    reach: SETTING_REACH.INTEGRATION,
    place: { link: { page: SETTINGS_PAGE.CONNECTED_ACCOUNTS, sub: provider }, anchor: provider },
  };
}

export const TIERED_SETTINGS: readonly TieredSetting[] = [
  ...APP_SETTING_FIELDS.flatMap(schemaSetting),
  ...Object.entries<AnchoredSetting>(ANCHORED_SETTING).map(anchoredSetting),
  ...LISTED_EXPERIMENTS.map(experimentSetting),
  ...INTEGRATION_PROVIDER_LIST.map(integrationSetting),
];

const BY_KEY: ReadonlyMap<string, TieredSetting> = new Map(
  TIERED_SETTINGS.map((setting) => [setting.key, setting]),
);

export function tieredSettingOf(key: string): TieredSetting | undefined {
  return BY_KEY.get(key);
}

export function settingPlaceOf(key: string): SettingPlace | undefined {
  return BY_KEY.get(key)?.place;
}

export interface SetupPlace {
  readonly link: SettingsLink;
  readonly anchor?: string | undefined;
}

interface SetupAskPlace {
  readonly key: string;
  readonly destination?: SetupDestination | undefined;
}

function destinationPlace(destination: SetupDestination): SetupPlace | undefined {
  const page = settingsViewNamed(destination.page);

  if (page === undefined) return undefined;
  const sub = settingsSubNamed(page, destination.sub);

  return {
    link: { page, ...(sub === undefined ? undefined : { sub }) },
    anchor: destination.anchor,
  };
}

const SETUP_KEY_PAGE: ReadonlyMap<string, SettingsView> = new Map([
  [SKILL_SETUP_KEY.INSTALL_PERSONAL, SETTINGS_PAGE.SKILLS],
  [SKILL_SETUP_KEY.INSTALL_WORKSPACE, SETTINGS_PAGE.SKILLS],
  [SKILL_SETUP_KEY.REMOVE, SETTINGS_PAGE.SKILLS],
  [WORKSPACE_SETUP_KEY.MEMBER_REMOVE, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.MEMBER_ROLE, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INVITE, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INVITATION_CANCEL, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.INTEGRATION_DISCONNECT, SETTINGS_PAGE.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.SENTRY_DISCONNECT, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.VARIABLE_DELETE, SETTINGS_PAGE.ENVIRONMENT],
  [WORKSPACE_SETUP_KEY.MCP_SERVER_DELETE, SETTINGS_PAGE.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.MCP_CLIENT_REVOKE, SETTINGS_PAGE.MCP],
  [WORKSPACE_SETUP_KEY.REPOSITORY_PIN, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.APP_REPOSITORY, SETTINGS_PAGE.CONNECTED_ACCOUNTS],
  [WORKSPACE_SETUP_KEY.TOKEN_REPOSITORY, SETTINGS_PAGE.WORKSPACE],
  [WORKSPACE_SETUP_KEY.SLACK_CHANNEL, SETTINGS_PAGE.WORKSPACE],
]);

function fallbackPlace(key: string): SetupPlace | undefined {
  const page = settingsViewNamed(key) ?? SETUP_KEY_PAGE.get(key);

  return page === undefined ? undefined : { link: { page } };
}

export function setupPlaceOf({ key, destination }: SetupAskPlace): SetupPlace | undefined {
  const place =
    (destination === undefined ? undefined : destinationPlace(destination)) ??
    settingPlaceOf(key) ??
    fallbackPlace(key);

  if (place === undefined || destination?.workspaceId === undefined) return place;

  if (!settingsPageInWorkspace(place.link.page)) return place;

  return { ...place, link: { ...place.link, workspaceId: destination.workspaceId } };
}

export function setupPageOf(asked: SetupAskPlace): SettingsView | undefined {
  return setupPlaceOf(asked)?.link.page;
}

export function isPreferenceSettingKey(key: string): key is AccountPreferenceField {
  return BY_KEY.get(key)?.reach === SETTING_REACH.PREFERENCE;
}

export function settingValueLabel(key: string, value: SettingValue): string {
  if (isToggle(value)) return value ? TOGGLE_WORDS.ON : TOGGLE_WORDS.OFF;

  if (key === SETTINGS_SEARCH_ROW.ENVIRONMENT_SANDBOX && isCount(value)) {
    return sandboxSizeWords(value);
  }

  if (key === SETTINGS_SEARCH_ROW.AGENT_MODEL) return modelLabel(String(value));

  if (key === SETTINGS_SEARCH_ROW.AGENT_EFFORT) return effortLabel(String(value));

  const option = BY_KEY.get(key)?.options?.find((each) => each.value === String(value));

  return option?.label ?? String(value);
}
