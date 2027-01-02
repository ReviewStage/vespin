import { AGENT_MACHINE, contextWindowSchema } from "@repo/features/agent-wire";
import { CHAPTERS_PICK_LIST } from "@repo/features/chapters-model-choice";
import { LINK_OPEN_LIST } from "@repo/features/link-open";
import { USAGE_DISPLAY_MODE_LIST } from "@repo/features/usage-display";
import { LiveVoiceSchema } from "@repo/features/voices";
import {
  AGENT_ENTER_LIST,
  COMMIT_AUTHOR_LIST,
  PERMISSION_MODE_LIST,
  PULL_REQUEST_OPEN_LIST,
  SOUND_WHEN_LIST,
  WORKING_STYLE_LIST,
} from "@repo/settings";
import {
  COMMAND_PREFIX,
  SANDBOX_VCPU_SIZES,
  type WireValue,
  WireValueSchema,
  wireUuidSchema,
} from "@repo/wire";
import { COMPLETION_SOUNDS } from "@repo/wire/app-settings";
import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";

function unsetWhenUnreadable<S extends Schema.Constraint>(value: S) {
  return Schema.catchDecoding<S>(() => Effect.succeed(Option.none()))(value);
}

function strictOnWrite<S extends Schema.Constraint>(value: S) {
  return Schema.optionalKey(unsetWhenUnreadable(value));
}

function entriesOf<S extends Schema.Constraint>(value: S) {
  return Schema.Record(Schema.String, unsetWhenUnreadable(value));
}

const agentChoiceFields = {
  agentModel: strictOnWrite(Schema.String),
  agentEffort: strictOnWrite(Schema.String),
  agentContextWindow: strictOnWrite(Schema.NullOr(contextWindowSchema)),
  agentPermissionMode: strictOnWrite(Schema.Literals(PERMISSION_MODE_LIST)),
  workingStyle: strictOnWrite(Schema.Literals(WORKING_STYLE_LIST)),
  voice: strictOnWrite(LiveVoiceSchema),
  updatedAt: strictOnWrite(Schema.DateFromString),
};

export const StoredViewChoiceSchema = Schema.Struct({
  id: Schema.String,
  value: WireValueSchema,
  updatedAt: Schema.DateFromString,
});

const viewChoicesByKey = entriesOf(StoredViewChoiceSchema);

const StoredAllowedCommandSchema = Schema.Struct({
  id: wireUuidSchema,
  prefix: Schema.Array(Schema.String).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(COMMAND_PREFIX.MAX_TOKENS),
  ),
  agentId: Schema.NullOr(wireUuidSchema),
  createdAt: Schema.DateFromString,
});

export type StoredAllowedCommand = typeof StoredAllowedCommandSchema.Type;

export const StoredAllowedCommandsSchema = Schema.Array(StoredAllowedCommandSchema);

export const UserPreferencesSchema = Schema.Struct({
  ...agentChoiceFields,
  linkOpen: strictOnWrite(Schema.Literals(LINK_OPEN_LIST)),
  pullRequestOpen: strictOnWrite(Schema.Literals(PULL_REQUEST_OPEN_LIST)),
  agentEnter: strictOnWrite(Schema.Literals(AGENT_ENTER_LIST)),
  commitAuthor: strictOnWrite(Schema.Literals(COMMIT_AUTHOR_LIST)),
  setupFinished: strictOnWrite(Schema.Boolean),
  setupPlace: strictOnWrite(Schema.String),
  soundWhen: strictOnWrite(Schema.Literals(SOUND_WHEN_LIST)),
  completionSound: strictOnWrite(Schema.Literals(COMPLETION_SOUNDS)),
  askSound: strictOnWrite(Schema.Literals(COMPLETION_SOUNDS)),
  turnNotifications: strictOnWrite(Schema.Boolean),
  onboardingSurvey: strictOnWrite(Schema.String),
  introsSeen: strictOnWrite(Schema.String),
  tipsSeen: strictOnWrite(Schema.String),
  githubWakesOff: strictOnWrite(Schema.String),
  newAgentServersOff: strictOnWrite(Schema.String),
  workspaceOrder: strictOnWrite(Schema.String),
  usageInSidebar: strictOnWrite(Schema.Boolean),
  usageDisplayMode: strictOnWrite(Schema.Literals(USAGE_DISPLAY_MODE_LIST)),
  pinnedUsageWindows: strictOnWrite(Schema.String),
  usageProviderOrder: strictOnWrite(Schema.String),
  inbox: strictOnWrite(Schema.Boolean),
  showTips: strictOnWrite(Schema.Boolean),
  developerMode: strictOnWrite(Schema.Boolean),
  lineNumbers: strictOnWrite(Schema.Boolean),
  wordWrap: strictOnWrite(Schema.Boolean),
  diffLayout: strictOnWrite(Schema.String),
  diffIndicators: strictOnWrite(Schema.String),
  inlineDiff: strictOnWrite(Schema.String),
  diffBackgrounds: strictOnWrite(Schema.Boolean),
  diffDarkTheme: strictOnWrite(Schema.String),
  diffLightTheme: strictOnWrite(Schema.String),
  diffFont: strictOnWrite(Schema.String),
  diffLigatures: strictOnWrite(Schema.Boolean),
  diffMinimizeComments: strictOnWrite(Schema.Boolean),
  chaptersModel: strictOnWrite(Schema.Literals(CHAPTERS_PICK_LIST)),
  experiments: strictOnWrite(entriesOf(Schema.Boolean)),
  slackNotifications: strictOnWrite(Schema.Boolean),
  runsOnMachine: strictOnWrite(Schema.Literals(Object.values(AGENT_MACHINE))),
  runsOnDeviceId: strictOnWrite(Schema.NullOr(Schema.String)),
  allowedCommands: strictOnWrite(StoredAllowedCommandsSchema),
  viewChoices: strictOnWrite(
    Schema.Struct({
      account: strictOnWrite(viewChoicesByKey),
      workspaces: strictOnWrite(entriesOf(viewChoicesByKey)),
    }),
  ),
});

export type UserPreferences = typeof UserPreferencesSchema.Type;

export type UserPreferencesJson = typeof UserPreferencesSchema.Encoded;

export const MemberPreferencesSchema = Schema.Struct(agentChoiceFields);

export type MemberPreferencesJson = typeof MemberPreferencesSchema.Encoded;

export const OrganizationSettingsSchema = Schema.Struct({
  sandboxSize: strictOnWrite(
    Schema.Struct({
      vcpus: Schema.Literals(SANDBOX_VCPU_SIZES),
      updatedAt: Schema.DateFromString,
    }),
  ),
});

export type OrganizationSettingsJson = typeof OrganizationSettingsSchema.Encoded;

export function jsonMerged(
  target: AnyPgColumn | SQL,
  path: readonly string[],
  keys: Readonly<Record<string, WireValue>>,
): SQL {
  const [head, ...rest] = path;

  if (head === undefined) return sql`${target} || ${JSON.stringify(keys)}::jsonb`;
  const inner = jsonMerged(sql`coalesce(${target} -> ${head}::text, '{}'::jsonb)`, rest, keys);

  return sql`${target} || jsonb_build_object(${head}::text, ${inner})`;
}
