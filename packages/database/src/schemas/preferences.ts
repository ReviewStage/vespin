import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import type { AgentMachineKind, ContextWindow } from "@repo/features/agent-wire";
import type { ChaptersPick } from "@repo/features/chapters-model-choice";
import type { LinkOpen } from "@repo/features/link-open";
import type { LiveVoice } from "@repo/features/voices";
import type {
  AgentEnter,
  CommitAuthor,
  ExperimentChoices,
  PullRequestOpen,
  SoundWhen,
  WorkingStyle,
} from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { sql } from "drizzle-orm";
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
import { createdAt, timestamptz } from "./_helpers.js";
import { member, user } from "./auth.js";
import { device } from "./device.js";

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
    developerMode: boolean("developer_mode"),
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
    runsOnDeviceId: uuid("runs_on_device_id").references(() => device.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at"),
  },
  (table) => [
    index("account_preference_runs_on_device")
      .on(table.runsOnDeviceId)
      .where(sql`${table.runsOnDeviceId} is not null`),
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
  ],
);
