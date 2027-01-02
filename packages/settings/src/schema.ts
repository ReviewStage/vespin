import { LINK_OPEN, LINK_OPEN_LABEL, LINK_OPEN_LIST } from "@repo/features/link-open";
import {
  MACHINE_COMMAND_MODE,
  MACHINE_COMMAND_MODE_LIST,
  machineCommandModeSchema,
} from "@repo/features/machine-command-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  USAGE_DISPLAY_MODE_LABEL,
  USAGE_DISPLAY_MODE_LIST,
  USAGE_PREFERENCE_DEFAULT,
  usageListJson,
} from "@repo/features/usage-display";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import {
  APP_SETTING_ID,
  COMPLETION_SOUND,
  COMPLETION_SOUND_LABEL,
  COMPLETION_SOUNDS,
  isAppSettingId,
  isCustomCompletionSound,
} from "@repo/wire/app-settings";
import { Schema } from "effect";
import {
  AGENT_ENTER,
  AGENT_ENTER_DETAIL,
  AGENT_ENTER_LABEL,
  AGENT_ENTER_LIST,
} from "./agent-enter.js";
import { HOST_CAPABILITY } from "./capabilities.js";
import {
  COMMIT_AUTHOR_DEFAULT,
  COMMIT_AUTHOR_LABEL,
  COMMIT_AUTHOR_LIST,
  COMMIT_AUTHOR_RETIRED,
} from "./commit-author.js";
import { COMPUTER_USE_DETAIL, COMPUTER_USE_LABEL, computerUseAppsJson } from "./computer-use.js";
import {
  DIFF_FONT,
  DIFF_FONT_SIZES,
  DIFF_INDICATORS,
  DIFF_LAYOUT,
  DIFF_LINE_HEIGHT,
  DIFF_THEMES,
  INLINE_DIFF,
} from "./diff-view.js";
import { githubWakesOffJson } from "./github-wakes.js";
import {
  KEEP_AWAKE,
  KEEP_AWAKE_DEFAULT,
  KEEP_AWAKE_LABEL,
  KEEP_AWAKE_LIST,
  KEEP_AWAKE_OPTION_LABEL,
} from "./keep-awake.js";
import { MACHINE_COMMAND_MODE_LABEL, MACHINE_COMMANDS_LABEL } from "./machine-commands.js";
import { newAgentServersOffJson } from "./new-agent-servers.js";
import { onboardingSurveyJson } from "./onboarding-survey.js";
import {
  PERMISSION_MODE_DEFAULT,
  PERMISSION_MODE_HINT,
  PERMISSION_MODE_LABEL,
  PERMISSION_MODE_LIST,
} from "./permission-mode.js";
import {
  PULL_REQUEST_OPEN_DEFAULT,
  PULL_REQUEST_OPEN_LABEL,
  PULL_REQUEST_OPEN_LIST,
} from "./pull-request-open.js";
import {
  accountToggleSetting,
  booleanChoiceSetting,
  buildToggleSetting,
  choiceSetting,
  hiddenSetting,
  toggleSetting,
} from "./schema-builders.js";
import {
  SETTING_SECTION,
  SETTING_TIER,
  SETTINGS_PAGE,
  type SettingsVisibility,
} from "./schema-types.js";
import { seenIdsJson } from "./seen-ids.js";
import { setupPlaceJson } from "./setup-place.js";
import { SOUND_WHEN, SOUND_WHEN_LABEL, SOUND_WHEN_LIST } from "./sound-when.js";
import { THEME, THEME_LIST, type Theme } from "./theme.js";
import { OFFERED_VOICE_LIST, voiceGroup, voiceOptionLabel, voiceTag } from "./voice-choice.js";
import {
  WORKING_STYLE_DEFAULT,
  WORKING_STYLE_HINT,
  WORKING_STYLE_LABEL,
  WORKING_STYLE_LIST,
} from "./working-style.js";
import { workspaceOrderJson } from "./workspace-order.js";
import { ZOOM_ACTUAL_SIZE, ZOOM_PERCENTS } from "./zoom.js";

export {
  SETTING_SECTION,
  SETTING_TIER,
  SETTINGS_PAGE,
  type SettingSection,
  type SettingSwitch,
  type SettingsPage,
  type SettingTier,
} from "./schema-types.js";

export { isAppSettingId };

function themeOptionLabel(theme: Theme): string {
  return theme.charAt(0).toUpperCase() + theme.slice(1);
}

const RECIPE_SOUNDS = COMPLETION_SOUNDS.filter((sound) => !isCustomCompletionSound(sound));

const FINISH_SOUNDS = [COMPLETION_SOUND.CUSTOM, ...RECIPE_SOUNDS];

const ASK_SOUNDS = [COMPLETION_SOUND.CUSTOM_ASK, ...RECIPE_SOUNDS];

const DIFF_LAYOUT_LIST = Object.values(DIFF_LAYOUT);
const DIFF_INDICATORS_LIST = Object.values(DIFF_INDICATORS);
const INLINE_DIFF_LIST = Object.values(INLINE_DIFF);
const DIFF_FONT_LIST = Object.values(DIFF_FONT);
const DIFF_LINE_HEIGHT_LIST = Object.values(DIFF_LINE_HEIGHT);
const DIFF_DARK_THEME_LIST = DIFF_THEMES.DARK.map((theme) => theme.id);
const DIFF_LIGHT_THEME_LIST = DIFF_THEMES.LIGHT.map((theme) => theme.id);

const storedMachineCommandModeSchema = Schema.Union([
  machineCommandModeSchema,
  Schema.Literal(true).transform(MACHINE_COMMAND_MODE.ASK),
  Schema.Literal(false).transform(MACHINE_COMMAND_MODE.NEVER),
]);

const microphoneRouteDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.MICROPHONE);

const desktopAppDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.DESKTOP_APP);

const updatesDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.UPDATES);

const accountDrawn = (view: SettingsVisibility): boolean => view.accountDrawn;

const workspaceDrawn = (view: SettingsVisibility): boolean =>
  view.accountDrawn && view.workspace !== undefined;

const inFileViewOnly = (): boolean => false;

export const APP_SETTING_SCHEMA = {
  theme: choiceSetting({
    field: "theme",
    id: APP_SETTING_ID.THEME,
    label: "Theme",
    values: THEME_LIST,
    token: (theme) => theme,
    optionLabel: themeOptionLabel,
    default: THEME.SYSTEM,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 5,
    tier: SETTING_TIER.JUST_DO,
  }),
  zoom: choiceSetting({
    field: "zoom",
    id: APP_SETTING_ID.ZOOM,
    label: "Zoom",
    values: ZOOM_PERCENTS,
    token: (percent) => String(percent),
    optionLabel: (percent) => `${percent}%`,
    default: ZOOM_ACTUAL_SIZE,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 7,
    visible: desktopAppDrawn,
    tier: SETTING_TIER.JUST_DO,
  }),
  openAtLogin: toggleSetting({
    field: "openAtLogin",
    id: APP_SETTING_ID.OPEN_AT_LOGIN,
    label: `Open ${PRODUCT_NAME} at login`,
    default: true,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 1,
    visible: desktopAppDrawn,
    tier: SETTING_TIER.JUST_DO,
  }),
  installUpdates: toggleSetting({
    field: "installUpdates",
    id: APP_SETTING_ID.INSTALL_UPDATES,
    label: "Install updates automatically",
    default: true,
    page: SETTINGS_PAGE.ABOUT,
    order: 1,
    visible: updatesDrawn,
    tier: SETTING_TIER.JUST_DO,
  }),
  macCommands: choiceSetting({
    field: "macCommands",
    id: APP_SETTING_ID.MACHINE_COMMANDS,
    label: MACHINE_COMMANDS_LABEL,
    values: MACHINE_COMMAND_MODE_LIST,
    token: (mode) => mode,
    optionLabel: (mode) => MACHINE_COMMAND_MODE_LABEL[mode],
    schema: storedMachineCommandModeSchema,
    default: MACHINE_COMMAND_MODE.ASK,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 2,
    visible: () => false,
    tier: SETTING_TIER.ASK,
  }),
  computerUse: toggleSetting({
    field: "computerUse",
    id: APP_SETTING_ID.COMPUTER_USE,
    label: COMPUTER_USE_LABEL,
    detail: COMPUTER_USE_DETAIL,
    default: true,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 3,
    visible: () => false,
    tier: SETTING_TIER.ASK,
  }),
  computerUseApps: hiddenSetting({
    field: "computerUseApps",
    id: APP_SETTING_ID.COMPUTER_USE_APPS,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 4,
    json: computerUseAppsJson,
  }),
  keepAwake: choiceSetting({
    field: "keepAwake",
    id: APP_SETTING_ID.KEEP_AWAKE,
    label: KEEP_AWAKE_LABEL,
    values: KEEP_AWAKE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => KEEP_AWAKE_OPTION_LABEL[choice],
    switch: { on: KEEP_AWAKE.WORKING, off: KEEP_AWAKE.NEVER },
    default: KEEP_AWAKE_DEFAULT,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 3,
    visible: desktopAppDrawn,
    tier: SETTING_TIER.JUST_DO,
  }),
  voice: choiceSetting({
    field: "voice",
    id: APP_SETTING_ID.VOICE,
    label: "Voice",
    values: OFFERED_VOICE_LIST,
    token: (voice) => voice,
    optionLabel: voiceOptionLabel,
    optionGroup: voiceGroup,
    optionTag: voiceTag,
    search: "Search voices",
    default: DEFAULT_LIVE_VOICE,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.VOICE,
    order: 30,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  linkOpen: choiceSetting({
    field: "linkOpen",
    id: APP_SETTING_ID.LINK_OPEN,
    label: `Open ${PRODUCT_NAME} links in`,
    values: LINK_OPEN_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => LINK_OPEN_LABEL[choice],
    default: LINK_OPEN.BROWSER,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 300,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  pullRequestOpen: choiceSetting({
    field: "pullRequestOpen",
    id: APP_SETTING_ID.PULL_REQUEST_OPEN,
    label: "Open pull requests in",
    values: PULL_REQUEST_OPEN_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => PULL_REQUEST_OPEN_LABEL[choice],
    default: PULL_REQUEST_OPEN_DEFAULT,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 302,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  openNewTask: toggleSetting({
    field: "openNewTask",
    id: APP_SETTING_ID.OPEN_NEW_TASK,
    label: "Open a task once it starts",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 305,
    visible: () => false,
  }),
  usageData: buildToggleSetting({
    field: "usageData",
    id: APP_SETTING_ID.USAGE_DATA,
    label: "Share usage data",
    default: true,
    unpackagedDefault: false,
    page: SETTINGS_PAGE.ACCOUNT,
    section: SETTING_SECTION.PRIVACY,
    order: 310,
    visible: accountDrawn,
    tier: SETTING_TIER.ASK,
  }),
  preferBuiltInMicrophone: booleanChoiceSetting({
    field: "preferBuiltInMicrophone",
    id: APP_SETTING_ID.PREFER_BUILT_IN_MICROPHONE,
    label: "Microphone",
    on: { label: "Built-in microphone", hint: "Recommended" },
    off: { label: "System default" },
    default: true,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 4,
    tier: SETTING_TIER.JUST_DO,
    visible: microphoneRouteDrawn,
  }),
  agentEnter: choiceSetting({
    field: "agentEnter",
    id: APP_SETTING_ID.AGENT_ENTER,
    label: "Follow-up behavior",
    detail: (settings) =>
      AGENT_ENTER_DETAIL[
        settings("agentEnter") === AGENT_ENTER.QUEUE ? AGENT_ENTER.QUEUE : AGENT_ENTER.STEER
      ],
    values: AGENT_ENTER_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => AGENT_ENTER_LABEL[choice],
    default: AGENT_ENTER.STEER,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.AGENT_PREFERENCES,
    order: 400,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  commitAuthor: choiceSetting({
    field: "commitAuthor",
    id: APP_SETTING_ID.COMMIT_AUTHOR,
    label: "Commit author",
    values: COMMIT_AUTHOR_LIST,
    retired: COMMIT_AUTHOR_RETIRED,
    token: (choice) => choice,
    optionLabel: (choice) => COMMIT_AUTHOR_LABEL[choice],
    default: COMMIT_AUTHOR_DEFAULT,
    page: SETTINGS_PAGE.GIT,
    order: 450,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  workingStyle: choiceSetting({
    field: "workingStyle",
    id: APP_SETTING_ID.WORKING_STYLE,
    label: "Working style",
    values: WORKING_STYLE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => WORKING_STYLE_LABEL[choice],
    optionHint: (choice) => WORKING_STYLE_HINT[choice],
    default: WORKING_STYLE_DEFAULT,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.MANAGERS,
    order: 50,
    tier: SETTING_TIER.ASK,
    visible: accountDrawn,
  }),
  agentPermissionMode: choiceSetting({
    field: "agentPermissionMode",
    id: APP_SETTING_ID.AGENT_PERMISSION_MODE,
    label: "Default permissions",
    values: PERMISSION_MODE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => PERMISSION_MODE_LABEL[choice],
    optionHint: (choice) => PERMISSION_MODE_HINT[choice],
    default: PERMISSION_MODE_DEFAULT,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.AGENT_PREFERENCES,
    order: 100,
    tier: SETTING_TIER.ASK,
    visible: accountDrawn,
  }),
  soundWhen: choiceSetting({
    field: "soundWhen",
    id: APP_SETTING_ID.SOUND_WHEN,
    label: "Sounds",
    values: SOUND_WHEN_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => SOUND_WHEN_LABEL[choice],
    switch: { on: SOUND_WHEN.BACKGROUND, off: SOUND_WHEN.OFF },
    default: SOUND_WHEN.BACKGROUND,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 500,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  completionSound: choiceSetting({
    field: "completionSound",
    id: APP_SETTING_ID.COMPLETION_SOUND,
    label: "Replies and updates",
    values: FINISH_SOUNDS,
    token: (sound) => sound,
    optionLabel: (sound) => COMPLETION_SOUND_LABEL[sound],
    default: COMPLETION_SOUND.CHIME,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 510,
    tier: SETTING_TIER.JUST_DO,
    visible: (view) =>
      view.accountDrawn && (view.settings.soundWhen ?? SOUND_WHEN.BACKGROUND) !== SOUND_WHEN.OFF,
  }),
  askSound: choiceSetting({
    field: "askSound",
    id: APP_SETTING_ID.ASK_SOUND,
    label: "When something needs you",
    values: ASK_SOUNDS,
    token: (sound) => sound,
    optionLabel: (sound) => COMPLETION_SOUND_LABEL[sound],
    default: COMPLETION_SOUND.KNOCK,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 515,
    tier: SETTING_TIER.JUST_DO,
    visible: (view) =>
      view.accountDrawn && (view.settings.soundWhen ?? SOUND_WHEN.BACKGROUND) !== SOUND_WHEN.OFF,
  }),
  turnNotifications: accountToggleSetting({
    field: "turnNotifications",
    id: APP_SETTING_ID.TURN_NOTIFICATIONS,
    label: "Desktop notifications",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 520,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  setupFinished: accountToggleSetting({
    field: "setupFinished",
    id: APP_SETTING_ID.SETUP_FINISHED,
    label: "Setup finished",
    default: false,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 900,
    visible: () => false,
  }),
  setupPlace: hiddenSetting({
    field: "setupPlace",
    id: APP_SETTING_ID.SETUP_PLACE,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 910,
    json: setupPlaceJson,
  }),
  onboardingSurvey: hiddenSetting({
    field: "onboardingSurvey",
    id: APP_SETTING_ID.ONBOARDING_SURVEY,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 920,
    json: onboardingSurveyJson,
  }),
  introsSeen: hiddenSetting({
    field: "introsSeen",
    id: APP_SETTING_ID.INTROS_SEEN,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 930,
    json: seenIdsJson,
  }),
  tipsSeen: hiddenSetting({
    field: "tipsSeen",
    id: APP_SETTING_ID.TIPS_SEEN,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 935,
    json: seenIdsJson,
  }),
  githubWakesOff: hiddenSetting({
    field: "githubWakesOff",
    id: APP_SETTING_ID.GITHUB_WAKES_OFF,
    page: SETTINGS_PAGE.GIT,
    order: 940,
    json: githubWakesOffJson,
  }),
  newAgentServersOff: hiddenSetting({
    field: "newAgentServersOff",
    id: APP_SETTING_ID.NEW_AGENT_SERVERS_OFF,
    page: SETTINGS_PAGE.AGENTS,
    order: 950,
    json: newAgentServersOffJson,
  }),
  workspaceOrder: hiddenSetting({
    field: "workspaceOrder",
    id: APP_SETTING_ID.WORKSPACE_ORDER,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 960,
    json: workspaceOrderJson,
  }),
  usageInSidebar: accountToggleSetting({
    field: "usageInSidebar",
    id: APP_SETTING_ID.USAGE_IN_SIDEBAR,
    label: "Show in sidebar",
    default: USAGE_PREFERENCE_DEFAULT.IN_SIDEBAR,
    page: SETTINGS_PAGE.USAGE,
    order: 10,
    visible: workspaceDrawn,
  }),
  usageDisplayMode: choiceSetting({
    field: "usageDisplayMode",
    id: APP_SETTING_ID.USAGE_DISPLAY_MODE,
    label: "Plan usage",
    values: USAGE_DISPLAY_MODE_LIST,
    token: (mode) => mode,
    optionLabel: (mode) => USAGE_DISPLAY_MODE_LABEL[mode],
    default: USAGE_PREFERENCE_DEFAULT.DISPLAY_MODE,
    page: SETTINGS_PAGE.USAGE,
    order: 20,
    visible: workspaceDrawn,
  }),
  pinnedUsageWindows: hiddenSetting({
    field: "pinnedUsageWindows",
    id: APP_SETTING_ID.PINNED_USAGE_WINDOWS,
    page: SETTINGS_PAGE.USAGE,
    order: 30,
    json: usageListJson,
  }),
  usageProviderOrder: hiddenSetting({
    field: "usageProviderOrder",
    id: APP_SETTING_ID.USAGE_PROVIDER_ORDER,
    page: SETTINGS_PAGE.USAGE,
    order: 40,
    json: usageListJson,
  }),
  inbox: accountToggleSetting({
    field: "inbox",
    id: APP_SETTING_ID.INBOX,
    label: "Use the Inbox",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    order: 306,
    visible: () => false,
  }),
  lineNumbers: accountToggleSetting({
    field: "lineNumbers",
    id: APP_SETTING_ID.LINE_NUMBERS,
    label: "Line numbers",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 225,
  }),
  wordWrap: accountToggleSetting({
    field: "wordWrap",
    id: APP_SETTING_ID.WORD_WRAP,
    label: "Word wrap",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 220,
  }),
  diffLayout: choiceSetting({
    field: "diffLayout",
    id: APP_SETTING_ID.DIFF_LAYOUT,
    label: "Layout",
    values: DIFF_LAYOUT_LIST,
    token: (layout) => layout,
    default: DIFF_LAYOUT.UNIFIED,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 200,
  }),
  diffIndicators: choiceSetting({
    field: "diffIndicators",
    id: APP_SETTING_ID.DIFF_INDICATORS,
    label: "Indicators",
    values: DIFF_INDICATORS_LIST,
    token: (indicators) => indicators,
    default: DIFF_INDICATORS.BARS,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 210,
  }),
  inlineDiff: choiceSetting({
    field: "inlineDiff",
    id: APP_SETTING_ID.DIFF_INLINE,
    label: "Changed words",
    values: INLINE_DIFF_LIST,
    token: (inline) => inline,
    default: INLINE_DIFF.WORD_ALT,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 205,
  }),
  diffBackgrounds: accountToggleSetting({
    field: "diffBackgrounds",
    id: APP_SETTING_ID.DIFF_BACKGROUNDS,
    label: "Backgrounds",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 215,
  }),
  diffDarkTheme: choiceSetting({
    field: "diffDarkTheme",
    id: APP_SETTING_ID.DIFF_DARK_THEME,
    label: "Dark theme",
    values: DIFF_DARK_THEME_LIST,
    token: (theme) => theme,
    default: "github-dark-default",
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 235,
  }),
  diffLightTheme: choiceSetting({
    field: "diffLightTheme",
    id: APP_SETTING_ID.DIFF_LIGHT_THEME,
    label: "Light theme",
    values: DIFF_LIGHT_THEME_LIST,
    token: (theme) => theme,
    default: "github-light-default",
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 240,
  }),
  diffFont: choiceSetting({
    field: "diffFont",
    id: APP_SETTING_ID.DIFF_FONT,
    label: "Font",
    values: DIFF_FONT_LIST,
    token: (font) => font,
    default: DIFF_FONT.SF_MONO,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 245,
  }),
  diffFontSize: choiceSetting({
    field: "diffFontSize",
    id: APP_SETTING_ID.DIFF_FONT_SIZE,
    label: "Font size",
    values: DIFF_FONT_SIZES,
    token: (size) => size,
    default: "11.5",
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 250,
  }),
  diffLineHeight: choiceSetting({
    field: "diffLineHeight",
    id: APP_SETTING_ID.DIFF_LINE_HEIGHT,
    label: "Line height",
    values: DIFF_LINE_HEIGHT_LIST,
    token: (height) => height,
    default: DIFF_LINE_HEIGHT.NORMAL,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 255,
  }),
  diffLigatures: accountToggleSetting({
    field: "diffLigatures",
    id: APP_SETTING_ID.DIFF_LIGATURES,
    label: "Ligatures",
    default: false,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 260,
  }),
  diffMinimizeComments: accountToggleSetting({
    field: "diffMinimizeComments",
    id: APP_SETTING_ID.DIFF_MINIMIZE_COMMENTS,
    label: "Minimize inline comments",
    default: false,
    page: SETTINGS_PAGE.PREFERENCES,
    visible: inFileViewOnly,
    order: 230,
  }),
  developerMode: accountToggleSetting({
    field: "developerMode",
    id: APP_SETTING_ID.DEVELOPER_MODE,
    label: "Developer mode",
    default: false,
    page: SETTINGS_PAGE.ABOUT,
    section: SETTING_SECTION.DEVELOPER,
    order: 900,
    tier: SETTING_TIER.JUST_DO,
  }),
} as const;
