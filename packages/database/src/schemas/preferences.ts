import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_MACHINE,
  type AgentMachineKind,
  CONTEXT_WINDOW,
  type ContextWindow,
} from "@repo/features/agent-wire";
import type { ChaptersPick } from "@repo/features/chapters-model-choice";
import { LINK_OPEN, type LinkOpen } from "@repo/features/link-open";
import { LIVE_VOICE, type LiveVoice } from "@repo/features/voices";
import {
  AGENT_ENTER,
  type AgentEnter,
  COMMIT_AUTHOR,
  type CommitAuthor,
  type ExperimentChoices,
  PULL_REQUEST_OPEN,
  type PullRequestOpen,
  SOUND_WHEN,
  type SoundWhen,
  WORKING_STYLE,
  type WorkingStyle,
} from "@repo/settings";
import { DIFF_INDICATORS, DIFF_LAYOUT, INLINE_DIFF } from "@repo/settings/diff-view";
import { COMPLETION_SOUND, type CompletionSound } from "@repo/wire/app-settings";
import {
  boolean,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, known, timestamptz } from "./_helpers.js";
import { member, user } from "./auth.js";

export const accountPreference = pgTable(
  "account_preference",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    linkOpen: text("link_open").$type<LinkOpen>(),
    pullRequestOpen: text("pull_request_open").$type<PullRequestOpen>(),
    agentEnter: text("agent_enter").$type<AgentEnter>(),
    commitAuthor: text("commit_author").$type<CommitAuthor>(),
    agentPermissionMode: text("agent_permission_mode").$type<AgentPermissionMode>(),
    workingStyle: text("working_style").$type<WorkingStyle>(),
    setupFinished: boolean("setup_finished"),
    setupPlace: text("setup_place"),
    soundWhen: text("sound_when").$type<SoundWhen>(),
    completionSound: text("completion_sound").$type<CompletionSound>(),
    askSound: text("ask_sound").$type<CompletionSound>(),
    voice: text("voice").$type<LiveVoice>(),
    turnNotifications: boolean("turn_notifications"),
    onboardingSurvey: text("onboarding_survey"),
    introsSeen: text("intros_seen"),
    tipsSeen: text("tips_seen"),
    githubWakesOff: text("github_wakes_off"),
    newAgentServersOff: text("new_agent_servers_off"),
    workspaceOrder: text("workspace_order"),
    inbox: boolean("inbox"),
    showTips: boolean("show_tips"),
    lineNumbers: boolean("line_numbers"),
    wordWrap: boolean("word_wrap"),
    diffLayout: text("diff_layout"),
    diffIndicators: text("diff_indicators"),
    inlineDiff: text("inline_diff"),
    diffBackgrounds: boolean("diff_backgrounds"),
    diffDarkTheme: text("diff_dark_theme"),
    diffLightTheme: text("diff_light_theme"),
    diffFont: text("diff_font"),
    diffLigatures: boolean("diff_ligatures"),
    diffMinimizeComments: boolean("diff_minimize_comments"),
    agentModel: text("agent_model"),
    agentEffort: text("agent_effort"),
    agentContextWindow: text("agent_context_window").$type<ContextWindow>(),
    chaptersModel: text("chapters_model").$type<ChaptersPick>(),
    experiments: jsonb("experiments").$type<ExperimentChoices>(),
    slackNotifications: boolean("slack_notifications"),
    runsOnMachine: text("runs_on_machine").$type<AgentMachineKind>(),
    runsOnDeviceId: uuid("runs_on_device_id"),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at"),
  },
  (table) => [
    known(table.linkOpen, LINK_OPEN),
    known(table.pullRequestOpen, PULL_REQUEST_OPEN),
    known(table.agentEnter, AGENT_ENTER),
    known(table.commitAuthor, COMMIT_AUTHOR),
    known(table.agentPermissionMode, AGENT_PERMISSION_MODE),
    known(table.workingStyle, WORKING_STYLE),
    known(table.soundWhen, SOUND_WHEN),
    known(table.completionSound, COMPLETION_SOUND),
    known(table.askSound, COMPLETION_SOUND),
    known(table.voice, LIVE_VOICE),
    known(table.diffLayout, DIFF_LAYOUT),
    known(table.diffIndicators, DIFF_INDICATORS),
    known(table.inlineDiff, INLINE_DIFF),
    known(table.agentContextWindow, CONTEXT_WINDOW),
    known(table.runsOnMachine, AGENT_MACHINE),
  ],
);

export const workspaceMemberPreference = pgTable(
  "workspace_member_preference",
  {
    organizationId: text("organization_id").notNull(),
    userId: text("user_id").notNull(),
    agentModel: text("agent_model"),
    agentEffort: text("agent_effort"),
    agentContextWindow: text("agent_context_window").$type<ContextWindow>(),
    agentPermissionMode: text("agent_permission_mode").$type<AgentPermissionMode>(),
    workingStyle: text("working_style").$type<WorkingStyle>(),
    voice: text("voice").$type<LiveVoice>(),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at"),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.userId] }),
    foreignKey({
      name: "workspace_member_preference_member_fkey",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    index("workspace_member_preference_user_id_idx").on(table.userId),
    known(table.agentContextWindow, CONTEXT_WINDOW),
    known(table.agentPermissionMode, AGENT_PERMISSION_MODE),
    known(table.workingStyle, WORKING_STYLE),
    known(table.voice, LIVE_VOICE),
  ],
);
