import { Schema } from "effect";

export const APP_SETTING_ID = {
  VOICE: "voice",
  VOICE_CAPTIONS: "voice_captions",
  VIDEO_AVATAR: "video_avatar",
  DUCK_OTHER_MEDIA: "duck_other_media",
  PREFER_BUILT_IN_MICROPHONE: "prefer_built_in_microphone",
  AGENT_ENTER: "agent_enter",
  COMMIT_AUTHOR: "commit_author",
  AGENT_PERMISSION_MODE: "agent_permission_mode",
  WORKING_STYLE: "working_style",
  QUIET_DURING_MEETINGS: "quiet_during_meetings",
  ANNOUNCE_SESSIONS: "announce_sessions",
  SHOW_IN_DOCK: "show_in_dock",
  OPEN_AT_LOGIN: "open_at_login",
  INSTALL_UPDATES: "install_updates",
  AGENT_NOTIFICATIONS: "agent_notifications",
  MACHINE_COMMANDS: "mac_commands",
  KEEP_AWAKE: "keep_awake",
  COMPUTER_USE: "computer_use",
  COMPUTER_USE_APPS: "computer_use_apps",
  FORWARD_PORTS: "forward_ports",
  LOCAL_AGENTS: "local_agents",
  LOCAL_AGENTS_SANDBOX: "local_agents_sandbox",
  DEFAULT_WORKSPACE_PROVIDER: "default_workspace_provider",
  WORKSPACE_AGENT_MODEL: "workspace_agent_model",
  WORKSPACE_AGENT_EFFORT: "workspace_agent_effort",
  TALK_HOTKEY: "talk_hotkey",
  STOP_HOTKEY: "stop_hotkey",
  CALENDAR_SELECTED: "calendar_selected",
  THEME: "theme",
  ZOOM: "zoom",
  LINE_NUMBERS: "line_numbers",
  WORD_WRAP: "word_wrap",
  DIFF_LAYOUT: "diff_layout",
  DIFF_INDICATORS: "diff_indicators",
  DIFF_INLINE: "diff_inline",
  DIFF_BACKGROUNDS: "diff_backgrounds",
  DIFF_DARK_THEME: "diff_dark_theme",
  DIFF_LIGHT_THEME: "diff_light_theme",
  DIFF_FONT: "diff_font",
  DIFF_FONT_SIZE: "diff_font_size",
  DIFF_LINE_HEIGHT: "diff_line_height",
  DIFF_LIGATURES: "diff_ligatures",
  DIFF_MINIMIZE_COMMENTS: "diff_minimize_comments",
  LINK_OPEN: "link_open",
  USAGE_DATA: "usage_data",
  OPEN_NEW_TASK: "open_new_task",
  SETUP_FINISHED: "setup_finished",
  SETUP_PLACE: "setup_place",
  ONBOARDING_SURVEY: "onboarding_survey",
  INTROS_SEEN: "intros_seen",
  SOUND_WHEN: "sound_when",
  COMPLETION_SOUND: "completion_sound",
  ASK_SOUND: "ask_sound",
  TURN_NOTIFICATIONS: "turn_notifications",
  PULL_REQUEST_OPEN: "pull_request_open",
  GITHUB_WAKES_OFF: "github_wakes_off",
  NEW_AGENT_SERVERS_OFF: "new_agent_servers_off",
  WORKSPACE_ORDER: "workspace_order",
  INBOX: "inbox_on",
  DEVELOPER_MODE: "developer_mode",
} as const;

export type AppSettingId = (typeof APP_SETTING_ID)[keyof typeof APP_SETTING_ID];

const AppSettingIdSchema = Schema.Literals(Object.values(APP_SETTING_ID));

const readsAppSettingId = Schema.is(AppSettingIdSchema);

export function isAppSettingId(value: string): value is AppSettingId {
  return readsAppSettingId(value);
}
