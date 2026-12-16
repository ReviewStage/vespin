import { isLinkOpen, LINK_OPEN, LINK_OPEN_LABEL, LINK_OPEN_LIST } from "@repo/features/link-open";
import {
  MACHINE_COMMAND_MODE,
  MACHINE_COMMAND_MODE_LIST,
} from "@repo/features/machine-command-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import type { UnparsedWireValue } from "@repo/wire";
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
  isAgentEnter,
} from "./agent-enter.js";
import { HOST_CAPABILITY } from "./capabilities.js";
import {
  COMMIT_AUTHOR_DEFAULT,
  COMMIT_AUTHOR_DETAIL,
  COMMIT_AUTHOR_LABEL,
  COMMIT_AUTHOR_LIST,
  isCommitAuthor,
} from "./commit-author.js";
import { COMPUTER_USE_DETAIL, COMPUTER_USE_LABEL, isComputerUseAppsJson } from "./computer-use.js";
import {
  DIFF_FONT,
  DIFF_FONT_LABEL,
  DIFF_FONT_SIZES,
  DIFF_INDICATORS,
  DIFF_INDICATORS_LABEL,
  DIFF_LAYOUT,
  DIFF_LAYOUT_LABEL,
  DIFF_LINE_HEIGHT,
  DIFF_LINE_HEIGHT_LABEL,
  DIFF_THEMES,
  INLINE_DIFF,
  INLINE_DIFF_LABEL,
} from "./diff-view.js";
import { EXPERIMENT, experimentOn } from "./experiments.js";
import { isGitHubWakesOffJson } from "./github-wakes.js";
import { isIntrosSeenJson } from "./intros.js";
import {
  isKeepAwake,
  KEEP_AWAKE_DEFAULT,
  KEEP_AWAKE_DETAIL,
  KEEP_AWAKE_LABEL,
  KEEP_AWAKE_LIST,
  KEEP_AWAKE_OPTION_LABEL,
} from "./keep-awake.js";
import {
  isMachineCommandMode,
  MACHINE_COMMAND_MODE_LABEL,
  MACHINE_COMMANDS_LABEL,
} from "./machine-commands.js";
import { isNewAgentServersOffJson } from "./new-agent-servers.js";
import { isOnboardingSurveyJson } from "./onboarding-survey.js";
import {
  isPermissionMode,
  PERMISSION_MODE_DEFAULT,
  PERMISSION_MODE_HINT,
  PERMISSION_MODE_LABEL,
  PERMISSION_MODE_LIST,
} from "./permission-mode.js";
import {
  isPullRequestOpen,
  PULL_REQUEST_OPEN_DEFAULT,
  PULL_REQUEST_OPEN_LABEL,
  PULL_REQUEST_OPEN_LIST,
} from "./pull-request-open.js";
import {
  accountToggleSetting,
  buildToggleSetting,
  choiceSetting,
  hiddenSetting,
  optional,
  toggleSetting,
} from "./schema-builders.js";
import {
  SETTING_SECTION,
  SETTING_SIDE_EFFECT,
  SETTING_TIER,
  SETTINGS_PAGE,
  SETTINGS_RESET_SCOPE,
  type SettingsVisibility,
} from "./schema-types.js";
import { isSetupPlaceJson } from "./setup-place.js";
import { isSoundWhen, SOUND_WHEN, SOUND_WHEN_LABEL, SOUND_WHEN_LIST } from "./sound-when.js";
import { isTheme, THEME, THEME_LIST, type Theme } from "./theme.js";
import { isTipsSeenJson } from "./tips.js";
import {
  isLiveVoice,
  OFFERED_VOICE_LIST,
  voiceGroup,
  voiceOptionLabel,
  voiceTag,
} from "./voice-choice.js";
import {
  isWorkingStyle,
  WORKING_STYLE_DEFAULT,
  WORKING_STYLE_DETAIL,
  WORKING_STYLE_HINT,
  WORKING_STYLE_LABEL,
  WORKING_STYLE_LIST,
} from "./working-style.js";
import { isWorkspaceOrderJson } from "./workspace-order.js";
import { isZoomPercent, ZOOM_ACTUAL_SIZE, ZOOM_PERCENTS } from "./zoom.js";

export {
  SETTING_SECTION,
  SETTING_SIDE_EFFECT,
  SETTING_TIER,
  SETTINGS_PAGE,
  SETTINGS_RESET_SCOPE,
  type SettingSection,
  type SettingSideEffectId,
  type SettingsPage,
  type SettingsResetScope,
  type SettingTier,
} from "./schema-types.js";

export { APP_SETTING_ID, isAppSettingId };

export const DIFF_SETTING_GROUPS = [
  { section: SETTING_SECTION.DIFF, title: "Diff" },
  { section: SETTING_SECTION.LINES, title: "Lines" },
  { section: SETTING_SECTION.TEXT, title: "Text" },
] as const;

export type DiffSettingSection = (typeof DIFF_SETTING_GROUPS)[number]["section"];

function themeOptionLabel(theme: Theme): string {
  return theme.charAt(0).toUpperCase() + theme.slice(1);
}

function oneOf<Value extends string>(values: readonly Value[]) {
  const reads = Schema.is(Schema.Literals(values));

  return (value: UnparsedWireValue): value is Value => reads(value);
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

function themeLabel(themes: readonly { readonly id: string; readonly label: string }[]) {
  return (id: string): string => themes.find((theme) => theme.id === id)?.label ?? id;
}

function machineCommandModeGuard(value: UnparsedWireValue) {
  if (value === true) return optional(MACHINE_COMMAND_MODE.ASK, isMachineCommandMode);

  if (value === false) return optional(MACHINE_COMMAND_MODE.NEVER, isMachineCommandMode);

  return optional(value, isMachineCommandMode);
}

const microphoneRouteDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.MICROPHONE);

const desktopAppDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.DESKTOP_APP);

const updatesDrawn = (view: SettingsVisibility): boolean =>
  view.capabilities.includes(HOST_CAPABILITY.UPDATES);

const accountDrawn = (view: SettingsVisibility): boolean => view.accountDrawn;

export const APP_SETTING_SCHEMA = {
  theme: choiceSetting({
    field: "theme",
    id: APP_SETTING_ID.THEME,
    label: "Theme",
    values: THEME_LIST,
    token: (theme) => theme,
    optionLabel: themeOptionLabel,
    guard: (value: UnparsedWireValue) => optional(value, isTheme),
    default: THEME.SYSTEM,
    page: SETTINGS_PAGE.APPEARANCE,
    order: 5,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  zoom: choiceSetting({
    field: "zoom",
    id: APP_SETTING_ID.ZOOM,
    label: "Zoom",
    values: ZOOM_PERCENTS,
    token: (percent) => String(percent),
    optionLabel: (percent) => `${percent}%`,
    guard: (value: UnparsedWireValue) => optional(value, isZoomPercent),
    default: ZOOM_ACTUAL_SIZE,
    page: SETTINGS_PAGE.APPEARANCE,
    order: 7,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    visible: desktopAppDrawn,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    sideEffect: SETTING_SIDE_EFFECT.LOGIN_ITEM,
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
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  macCommands: choiceSetting({
    field: "macCommands",
    id: APP_SETTING_ID.MACHINE_COMMANDS,
    label: MACHINE_COMMANDS_LABEL,
    values: MACHINE_COMMAND_MODE_LIST,
    token: (mode) => mode,
    optionLabel: (mode) => MACHINE_COMMAND_MODE_LABEL[mode],
    guard: machineCommandModeGuard,
    default: MACHINE_COMMAND_MODE.ASK,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 2,
    visible: () => false,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.ASK,
  }),
  computerUseApps: hiddenSetting({
    field: "computerUseApps",
    id: APP_SETTING_ID.COMPUTER_USE_APPS,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 4,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isComputerUseAppsJson,
  }),
  keepAwake: choiceSetting({
    field: "keepAwake",
    id: APP_SETTING_ID.KEEP_AWAKE,
    label: KEEP_AWAKE_LABEL,
    detail: (settings) =>
      KEEP_AWAKE_DETAIL[
        KEEP_AWAKE_LIST.find((choice) => choice === settings("keepAwake")) ?? KEEP_AWAKE_DEFAULT
      ],
    values: KEEP_AWAKE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => KEEP_AWAKE_OPTION_LABEL[choice],
    guard: (value: UnparsedWireValue) => optional(value, isKeepAwake),
    default: KEEP_AWAKE_DEFAULT,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 3,
    visible: desktopAppDrawn,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  voice: choiceSetting({
    field: "voice",
    id: APP_SETTING_ID.VOICE,
    label: "Voice",
    detail: "A new voice applies on the next call.",
    values: OFFERED_VOICE_LIST,
    token: (voice) => voice,
    optionLabel: voiceOptionLabel,
    optionGroup: voiceGroup,
    optionTag: voiceTag,
    search: "Search voices",
    guard: (value: UnparsedWireValue) => optional(value, isLiveVoice),
    default: DEFAULT_LIVE_VOICE,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.VOICE,
    order: 30,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    guard: (value: UnparsedWireValue) => optional(value, isLinkOpen),
    default: LINK_OPEN.BROWSER,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 300,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    guard: (value: UnparsedWireValue) => optional(value, isPullRequestOpen),
    default: PULL_REQUEST_OPEN_DEFAULT,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 302,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    sideEffect: SETTING_SIDE_EFFECT.NONE,
  }),
  usageData: buildToggleSetting({
    field: "usageData",
    id: APP_SETTING_ID.USAGE_DATA,
    label: "Share usage data",
    detail:
      "Counts of the features you use, recordings of this window with your words masked, and error and crash reports, from this device.",
    default: true,
    unpackagedDefault: false,
    page: SETTINGS_PAGE.ACCOUNT,
    section: SETTING_SECTION.PRIVACY,
    order: 310,
    visible: accountDrawn,
    sideEffect: SETTING_SIDE_EFFECT.USAGE_DATA,
    tier: SETTING_TIER.ASK,
  }),
  preferBuiltInMicrophone: toggleSetting({
    field: "preferBuiltInMicrophone",
    id: APP_SETTING_ID.PREFER_BUILT_IN_MICROPHONE,
    label: "Prefer the Mac's microphone",
    detail: "Dictation listens on it even when headphones are connected.",
    default: true,
    page: SETTINGS_PAGE.THIS_MAC,
    order: 4,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    guard: (value: UnparsedWireValue) => optional(value, isAgentEnter),
    default: AGENT_ENTER.STEER,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.AGENTS,
    order: 400,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  commitAuthor: choiceSetting({
    field: "commitAuthor",
    id: APP_SETTING_ID.COMMIT_AUTHOR,
    label: "Commit author",
    detail: (settings) => {
      const chosen = settings("commitAuthor");

      return COMMIT_AUTHOR_DETAIL[isCommitAuthor(chosen) ? chosen : COMMIT_AUTHOR_DEFAULT];
    },
    values: COMMIT_AUTHOR_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => COMMIT_AUTHOR_LABEL[choice],
    guard: (value: UnparsedWireValue) => optional(value, isCommitAuthor),
    default: COMMIT_AUTHOR_DEFAULT,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.AGENTS,
    order: 450,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  workingStyle: choiceSetting({
    field: "workingStyle",
    id: APP_SETTING_ID.WORKING_STYLE,
    label: "Working style",
    detail: WORKING_STYLE_DETAIL,
    values: WORKING_STYLE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => WORKING_STYLE_LABEL[choice],
    optionHint: (choice) => WORKING_STYLE_HINT[choice],
    guard: (value: UnparsedWireValue) => optional(value, isWorkingStyle),
    default: WORKING_STYLE_DEFAULT,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.MANAGERS,
    order: 50,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.ASK,
    visible: accountDrawn,
  }),
  agentPermissionMode: choiceSetting({
    field: "agentPermissionMode",
    id: APP_SETTING_ID.AGENT_PERMISSION_MODE,
    label: "Default permissions",
    detail: "For coding agents. Managers always run with full access.",
    values: PERMISSION_MODE_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => PERMISSION_MODE_LABEL[choice],
    optionHint: (choice) => PERMISSION_MODE_HINT[choice],
    guard: (value: UnparsedWireValue) => optional(value, isPermissionMode),
    default: PERMISSION_MODE_DEFAULT,
    page: SETTINGS_PAGE.AGENTS,
    section: SETTING_SECTION.NEW_AGENTS,
    order: 100,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.ASK,
    visible: accountDrawn,
  }),
  soundWhen: choiceSetting({
    field: "soundWhen",
    id: APP_SETTING_ID.SOUND_WHEN,
    label: "Play a sound",
    values: SOUND_WHEN_LIST,
    token: (choice) => choice,
    optionLabel: (choice) => SOUND_WHEN_LABEL[choice],
    guard: (value: UnparsedWireValue) => optional(value, isSoundWhen),
    default: SOUND_WHEN.OFF,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 500,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  completionSound: choiceSetting({
    field: "completionSound",
    id: APP_SETTING_ID.COMPLETION_SOUND,
    label: "When an agent finishes",
    values: FINISH_SOUNDS,
    token: (sound) => sound,
    optionLabel: (sound) => COMPLETION_SOUND_LABEL[sound],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(FINISH_SOUNDS)),
    default: COMPLETION_SOUND.CHIME,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 510,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: (view) =>
      view.accountDrawn && (view.settings.soundWhen ?? SOUND_WHEN.OFF) !== SOUND_WHEN.OFF,
  }),
  askSound: choiceSetting({
    field: "askSound",
    id: APP_SETTING_ID.ASK_SOUND,
    label: "When something needs you",
    detail: "A question for you, or a command waiting on your Mac",
    values: ASK_SOUNDS,
    token: (sound) => sound,
    optionLabel: (sound) => COMPLETION_SOUND_LABEL[sound],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(ASK_SOUNDS)),
    default: COMPLETION_SOUND.KNOCK,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 515,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: (view) =>
      view.accountDrawn && (view.settings.soundWhen ?? SOUND_WHEN.OFF) !== SOUND_WHEN.OFF,
  }),
  turnNotifications: accountToggleSetting({
    field: "turnNotifications",
    id: APP_SETTING_ID.TURN_NOTIFICATIONS,
    label: "Show a notification",
    default: false,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.NOTIFICATIONS,
    order: 520,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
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
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    visible: () => false,
  }),
  setupPlace: hiddenSetting({
    field: "setupPlace",
    id: APP_SETTING_ID.SETUP_PLACE,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 910,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isSetupPlaceJson,
  }),
  onboardingSurvey: hiddenSetting({
    field: "onboardingSurvey",
    id: APP_SETTING_ID.ONBOARDING_SURVEY,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 920,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isOnboardingSurveyJson,
  }),
  introsSeen: hiddenSetting({
    field: "introsSeen",
    id: APP_SETTING_ID.INTROS_SEEN,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 930,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isIntrosSeenJson,
  }),
  tipsSeen: hiddenSetting({
    field: "tipsSeen",
    id: APP_SETTING_ID.TIPS_SEEN,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 935,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isTipsSeenJson,
  }),
  githubWakesOff: hiddenSetting({
    field: "githubWakesOff",
    id: APP_SETTING_ID.GITHUB_WAKES_OFF,
    page: SETTINGS_PAGE.PREFERENCES,
    order: 940,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isGitHubWakesOffJson,
  }),
  newAgentServersOff: hiddenSetting({
    field: "newAgentServersOff",
    id: APP_SETTING_ID.NEW_AGENT_SERVERS_OFF,
    page: SETTINGS_PAGE.AGENTS,
    order: 950,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isNewAgentServersOffJson,
  }),
  workspaceOrder: hiddenSetting({
    field: "workspaceOrder",
    id: APP_SETTING_ID.WORKSPACE_ORDER,
    page: SETTINGS_PAGE.ACCOUNT,
    order: 960,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    guard: isWorkspaceOrderJson,
  }),
  inbox: accountToggleSetting({
    field: "inbox",
    id: APP_SETTING_ID.INBOX,
    label: "Use the Inbox",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 306,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: accountDrawn,
  }),
  showTips: accountToggleSetting({
    field: "showTips",
    id: APP_SETTING_ID.SHOW_TIPS,
    label: "Show tips",
    detail: "Show a tip about a feature you haven't tried at the bottom of the sidebar.",
    default: true,
    page: SETTINGS_PAGE.PREFERENCES,
    section: SETTING_SECTION.GENERAL,
    order: 307,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
    visible: (view) =>
      view.accountDrawn && experimentOn(view.settings.experiments, EXPERIMENT.TIPS),
  }),
  lineNumbers: accountToggleSetting({
    field: "lineNumbers",
    id: APP_SETTING_ID.LINE_NUMBERS,
    label: "Line numbers",
    default: true,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.LINES,
    order: 225,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  wordWrap: accountToggleSetting({
    field: "wordWrap",
    id: APP_SETTING_ID.WORD_WRAP,
    label: "Word wrap",
    default: true,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.LINES,
    order: 220,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffLayout: choiceSetting({
    field: "diffLayout",
    id: APP_SETTING_ID.DIFF_LAYOUT,
    label: "Layout",
    values: DIFF_LAYOUT_LIST,
    token: (layout) => layout,
    optionLabel: (layout) => DIFF_LAYOUT_LABEL[layout],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_LAYOUT_LIST)),
    default: DIFF_LAYOUT.UNIFIED,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.DIFF,
    order: 200,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffIndicators: choiceSetting({
    field: "diffIndicators",
    id: APP_SETTING_ID.DIFF_INDICATORS,
    label: "Indicators",
    values: DIFF_INDICATORS_LIST,
    token: (indicators) => indicators,
    optionLabel: (indicators) => DIFF_INDICATORS_LABEL[indicators],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_INDICATORS_LIST)),
    default: DIFF_INDICATORS.BARS,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.DIFF,
    order: 210,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  inlineDiff: choiceSetting({
    field: "inlineDiff",
    id: APP_SETTING_ID.DIFF_INLINE,
    label: "Changed words",
    values: INLINE_DIFF_LIST,
    token: (inline) => inline,
    optionLabel: (inline) => INLINE_DIFF_LABEL[inline],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(INLINE_DIFF_LIST)),
    default: INLINE_DIFF.WORD_ALT,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.DIFF,
    order: 205,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffBackgrounds: accountToggleSetting({
    field: "diffBackgrounds",
    id: APP_SETTING_ID.DIFF_BACKGROUNDS,
    label: "Backgrounds",
    default: true,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.DIFF,
    order: 215,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffDarkTheme: choiceSetting({
    field: "diffDarkTheme",
    id: APP_SETTING_ID.DIFF_DARK_THEME,
    label: "Dark theme",
    values: DIFF_DARK_THEME_LIST,
    token: (theme) => theme,
    optionLabel: themeLabel(DIFF_THEMES.DARK),
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_DARK_THEME_LIST)),
    default: "github-dark-default",
    search: "Search themes",
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 235,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffLightTheme: choiceSetting({
    field: "diffLightTheme",
    id: APP_SETTING_ID.DIFF_LIGHT_THEME,
    label: "Light theme",
    values: DIFF_LIGHT_THEME_LIST,
    token: (theme) => theme,
    optionLabel: themeLabel(DIFF_THEMES.LIGHT),
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_LIGHT_THEME_LIST)),
    default: "github-light-default",
    search: "Search themes",
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 240,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffFont: choiceSetting({
    field: "diffFont",
    id: APP_SETTING_ID.DIFF_FONT,
    label: "Font",
    values: DIFF_FONT_LIST,
    token: (font) => font,
    optionLabel: (font) => DIFF_FONT_LABEL[font],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_FONT_LIST)),
    default: DIFF_FONT.SF_MONO,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 245,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffFontSize: choiceSetting({
    field: "diffFontSize",
    id: APP_SETTING_ID.DIFF_FONT_SIZE,
    label: "Font size",
    values: DIFF_FONT_SIZES,
    token: (size) => size,
    optionLabel: (size) => `${size}px`,
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_FONT_SIZES)),
    default: "11.5",
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 250,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffLineHeight: choiceSetting({
    field: "diffLineHeight",
    id: APP_SETTING_ID.DIFF_LINE_HEIGHT,
    label: "Line height",
    values: DIFF_LINE_HEIGHT_LIST,
    token: (height) => height,
    optionLabel: (height) => DIFF_LINE_HEIGHT_LABEL[height],
    guard: (value: UnparsedWireValue) => optional(value, oneOf(DIFF_LINE_HEIGHT_LIST)),
    default: DIFF_LINE_HEIGHT.NORMAL,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 255,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffLigatures: accountToggleSetting({
    field: "diffLigatures",
    id: APP_SETTING_ID.DIFF_LIGATURES,
    label: "Ligatures",
    default: false,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.TEXT,
    order: 260,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  diffMinimizeComments: accountToggleSetting({
    field: "diffMinimizeComments",
    id: APP_SETTING_ID.DIFF_MINIMIZE_COMMENTS,
    label: "Minimize inline comments",
    default: false,
    page: SETTINGS_PAGE.APPEARANCE,
    section: SETTING_SECTION.LINES,
    order: 230,
    resetScope: SETTINGS_RESET_SCOPE.APPEARANCE,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
  developerMode: toggleSetting({
    field: "developerMode",
    id: APP_SETTING_ID.DEVELOPER_MODE,
    label: "Developer mode",
    default: false,
    page: SETTINGS_PAGE.ABOUT,
    section: SETTING_SECTION.DEVELOPER,
    order: 900,
    sideEffect: SETTING_SIDE_EFFECT.NONE,
    tier: SETTING_TIER.JUST_DO,
  }),
} as const;
