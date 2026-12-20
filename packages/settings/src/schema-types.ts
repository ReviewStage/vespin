import type { ProductSettingValue } from "@repo/features/analytics";
import type { UnparsedWireValue } from "@repo/wire";
import type { AppSettingId, DescribedSetting } from "@repo/wire/app-settings";
import type { HostCapability } from "./capabilities.js";
import type { ExperimentChoices } from "./experiments.js";
import type { SoundWhen } from "./sound-when.js";

export const SETTINGS_PAGE = {
  ACCOUNT: "account",
  PREFERENCES: "preferences",
  GIT: "git",
  APPEARANCE: "appearance",
  SHORTCUTS: "shortcuts",
  MEMORY: "memory",
  AGENTS: "agents",
  HOSTS: "hosts",
  MACHINES: "machines",
  CONNECTED_ACCOUNTS: "connected-accounts",
  MCP: "mcp",
  SKILLS: "skills",
  WORKSPACE: "workspace",
  USAGE: "usage",
  BILLING: "billing",
  ENVIRONMENT: "environment",
  THIS_MAC: "this-mac",
  EXPERIMENTAL: "experimental",
  ABOUT: "about",
} as const;

export type SettingsPage = (typeof SETTINGS_PAGE)[keyof typeof SETTINGS_PAGE];

export const SETTING_SECTION = {
  MAIN: "main",
  DIFF: "diff",
  LINES: "lines",
  TEXT: "text",
  GENERAL: "general",
  PRIVACY: "privacy",
  VOICE: "voice",
  AGENTS: "agents",
  MANAGERS: "managers",
  AGENT_PREFERENCES: "agent-preferences",
  NOTIFICATIONS: "notifications",
  DEVELOPER: "developer",
} as const;

export type SettingSection = (typeof SETTING_SECTION)[keyof typeof SETTING_SECTION];

export const SETTINGS_RESET_SCOPE = {
  APPEARANCE: "appearance",
} as const;

export type SettingsResetScope = (typeof SETTINGS_RESET_SCOPE)[keyof typeof SETTINGS_RESET_SCOPE];

export const SETTING_SIDE_EFFECT = {
  NONE: "none",
  LOGIN_ITEM: "login-item",
  USAGE_DATA: "usage-data",
} as const;

export type SettingSideEffectId = (typeof SETTING_SIDE_EFFECT)[keyof typeof SETTING_SIDE_EFFECT];

export const SETTING_TIER = {
  JUST_DO: "just-do",
  ASK: "ask",
  CLICK_ELSEWHERE: "click-elsewhere",
  NEVER: "never",
} as const;

export type SettingTier = (typeof SETTING_TIER)[keyof typeof SETTING_TIER];

export const SETTING_ROWS = {
  SCHEMA: "schema",
  BESPOKE: "bespoke",
} as const;

type SettingRows = (typeof SETTING_ROWS)[keyof typeof SETTING_ROWS];

export type StoredSettingValue = string | number | boolean | undefined;

export type AppSettingReader = (field: string) => StoredSettingValue;

export interface SettingGuardResult<Value> {
  valid: boolean;
  value: Value;
}

export interface SettingsVisibility {
  settings: { experiments: ExperimentChoices; soundWhen?: SoundWhen | undefined };
  accountDrawn: boolean;
  capabilities: readonly HostCapability[];
}

export interface SettingOption {
  value: string;
  label: string;
  hint?: string | undefined;
  group?: string | undefined;
  tag?: string | undefined;
}

export interface SettingSwitch {
  readonly on: string;
  readonly off: string;
}

export interface SettingControl<Value> {
  value: (stored: Value) => string;
  search?: string | undefined;
  switch?: SettingSwitch | undefined;
  options: (view: SettingsVisibility, current?: string) => readonly SettingOption[];
  stored: (token: string, view: SettingsVisibility) => Value | undefined;
}

export interface AppSettingSchemaEntry<
  Field extends string = string,
  Value = unknown,
  Id extends AppSettingId = AppSettingId,
  Default extends Value = Value,
> {
  readonly field: Field;
  readonly default: Default;
  readonly guard: (value: UnparsedWireValue) => SettingGuardResult<Value>;
  readonly page: SettingsPage;
  readonly section: SettingSection;
  readonly order: number;
  readonly resetScope?: SettingsResetScope | undefined;
  readonly sideEffect: SettingSideEffectId;
  readonly tier?: SettingTier | undefined;
  readonly rows: SettingRows;
  readonly ids: readonly Id[];
  readonly describe: (
    settings: AppSettingReader,
  ) => DescribedSetting | readonly DescribedSetting[] | undefined;
  readonly visible?: ((view: SettingsVisibility) => boolean) | undefined;
  readonly control?: SettingControl<Value> | undefined;
  readonly analytics?: { readonly value: (value: StoredSettingValue) => ProductSettingValue };
}
