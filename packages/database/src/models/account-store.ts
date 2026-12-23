import { storedAgentChoice } from "@repo/features/account-preferences-live";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { contextWindowSchema } from "@repo/features/agent-wire";
import {
  CHAPTERS_PICK_LIST,
  type ChaptersPick,
  chaptersModelFrom,
  chaptersProviderOf,
} from "@repo/features/chapters-model-choice";
import { LINK_OPEN_LIST, type LinkOpen } from "@repo/features/link-open";
import type { ModelChoice } from "@repo/features/models-wire";
import type { ModelApiProvider } from "@repo/features/provider-key-wire";
import { type LiveVoice, LiveVoiceSchema } from "@repo/features/voices";
import {
  type AccountExperiment,
  type AccountPreferences,
  AGENT_ENTER_LIST,
  type AgentEnter,
  accountPreferencesFromStored,
  COMMIT_AUTHOR_LIST,
  type CommitAuthor,
  DIFF_DISPLAY_FIELDS,
  type DiffDisplayField,
  type ExperimentChoices,
  experimentChoicesFrom,
  experimentOn,
  introsSeenUnion,
  NO_EXPERIMENTS,
  PERMISSION_MODE_LIST,
  PULL_REQUEST_OPEN_LIST,
  type PullRequestOpen,
  SOUND_WHEN_LIST,
  type SoundWhen,
  tipsSeenUnion,
  WORKING_STYLE_LIST,
  type WorkingStyle,
} from "@repo/settings";
import { WireValueSchema } from "@repo/wire";
import { COMPLETION_SOUNDS, type CompletionSound } from "@repo/wire/app-settings";
import { and, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { user } from "../schemas/auth.js";
import { accountPreference, workspaceMemberPreference } from "../schemas/preferences.js";
import { InstantColumnSchema } from "./columns.js";

export const WORKSPACE_PREFERENCE_KEYS = ["agentPermissionMode", "workingStyle", "voice"] as const;

type WorkspacePreferenceKey = (typeof WORKSPACE_PREFERENCE_KEYS)[number];

type AccountWidePreferences = Omit<AccountPreferences, WorkspacePreferenceKey>;

export interface AccountWidePreferencesRow {
  preferences: AccountWidePreferences;
  chaptersModel: ChaptersPick;
  experiments: ExperimentChoices;
  updatedAt: Date | undefined;
}

export interface AccountPreferencesRow extends AccountWidePreferencesRow {
  preferences: AccountPreferences;
  agent: ModelChoice | undefined;
}

export interface AccountPreferencesWritten extends AccountPreferencesRow {
  readonly txid: string;
}

type DiffDisplayWrite = { [Field in DiffDisplayField]?: NonNullable<AccountPreferences[Field]> };

export interface AccountPreferencesWrite extends DiffDisplayWrite {
  preferences?: AccountPreferences;
  linkOpen?: LinkOpen;
  pullRequestOpen?: PullRequestOpen;
  agentEnter?: AgentEnter;
  commitAuthor?: CommitAuthor;
  agentPermissionMode?: AgentPermissionMode;
  workingStyle?: WorkingStyle;
  setupFinished?: boolean;
  setupPlace?: string;
  soundWhen?: SoundWhen;
  completionSound?: CompletionSound;
  askSound?: CompletionSound;
  voice?: LiveVoice;
  turnNotifications?: boolean;
  onboardingSurvey?: string;
  introsSeen?: string;
  tipsSeen?: string;
  githubWakesOff?: string;
  newAgentServersOff?: string;
  workspaceOrder?: string;
  inbox?: boolean;
  agent?: ModelChoice;
  chaptersModel?: ChaptersPick;
  experiments?: ExperimentChoices;
}

export type AccountSeamEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const DIFF_DISPLAY_COLUMNS = {
  lineNumbers: accountPreference.lineNumbers,
  wordWrap: accountPreference.wordWrap,
  diffLayout: accountPreference.diffLayout,
  diffIndicators: accountPreference.diffIndicators,
  inlineDiff: accountPreference.inlineDiff,
  diffBackgrounds: accountPreference.diffBackgrounds,
  diffDarkTheme: accountPreference.diffDarkTheme,
  diffLightTheme: accountPreference.diffLightTheme,
  diffFont: accountPreference.diffFont,
  diffLigatures: accountPreference.diffLigatures,
  diffMinimizeComments: accountPreference.diffMinimizeComments,
} as const satisfies { readonly [Field in DiffDisplayField]: AnyPgColumn };

const PREFERENCE_COLUMNS = {
  linkOpen: accountPreference.linkOpen,
  pullRequestOpen: accountPreference.pullRequestOpen,
  agentEnter: accountPreference.agentEnter,
  commitAuthor: accountPreference.commitAuthor,
  agentPermissionMode: accountPreference.agentPermissionMode,
  workingStyle: accountPreference.workingStyle,
  setupFinished: accountPreference.setupFinished,
  setupPlace: accountPreference.setupPlace,
  soundWhen: accountPreference.soundWhen,
  completionSound: accountPreference.completionSound,
  askSound: accountPreference.askSound,
  voice: accountPreference.voice,
  turnNotifications: accountPreference.turnNotifications,
  onboardingSurvey: accountPreference.onboardingSurvey,
  introsSeen: accountPreference.introsSeen,
  tipsSeen: accountPreference.tipsSeen,
  githubWakesOff: accountPreference.githubWakesOff,
  newAgentServersOff: accountPreference.newAgentServersOff,
  workspaceOrder: accountPreference.workspaceOrder,
  inbox: accountPreference.inbox,
  agentModel: accountPreference.agentModel,
  agentEffort: accountPreference.agentEffort,
  agentContextWindow: accountPreference.agentContextWindow,
  chaptersModel: accountPreference.chaptersModel,
  experiments: accountPreference.experiments,
  updatedAt: accountPreference.updatedAt,
  ...DIFF_DISPLAY_COLUMNS,
};

const PreferenceRowSchema = Schema.Struct({
  linkOpen: Schema.NullOr(Schema.String),
  pullRequestOpen: Schema.NullOr(Schema.String),
  agentEnter: Schema.NullOr(Schema.String),
  commitAuthor: Schema.NullOr(Schema.String),
  agentPermissionMode: Schema.NullOr(Schema.String),
  workingStyle: Schema.NullOr(Schema.String),
  setupFinished: Schema.NullOr(Schema.Boolean),
  setupPlace: Schema.NullOr(Schema.String),
  soundWhen: Schema.NullOr(Schema.String),
  completionSound: Schema.NullOr(Schema.String),
  askSound: Schema.NullOr(Schema.String),
  voice: Schema.NullOr(Schema.String),
  turnNotifications: Schema.NullOr(Schema.Boolean),
  onboardingSurvey: Schema.NullOr(Schema.String),
  introsSeen: Schema.NullOr(Schema.String),
  tipsSeen: Schema.NullOr(Schema.String),
  githubWakesOff: Schema.NullOr(Schema.String),
  newAgentServersOff: Schema.NullOr(Schema.String),
  workspaceOrder: Schema.NullOr(Schema.String),
  inbox: Schema.NullOr(Schema.Boolean),
  agentModel: Schema.NullOr(Schema.String),
  agentEffort: Schema.NullOr(Schema.String),
  agentContextWindow: Schema.NullOr(contextWindowSchema),
  chaptersModel: Schema.NullOr(Schema.String),
  experiments: Schema.NullOr(WireValueSchema),
  updatedAt: Schema.NullOr(InstantColumnSchema),
  lineNumbers: Schema.NullOr(Schema.Boolean),
  wordWrap: Schema.NullOr(Schema.Boolean),
  diffLayout: Schema.NullOr(Schema.String),
  diffIndicators: Schema.NullOr(Schema.String),
  inlineDiff: Schema.NullOr(Schema.String),
  diffBackgrounds: Schema.NullOr(Schema.Boolean),
  diffDarkTheme: Schema.NullOr(Schema.String),
  diffLightTheme: Schema.NullOr(Schema.String),
  diffFont: Schema.NullOr(Schema.String),
  diffLigatures: Schema.NullOr(Schema.Boolean),
  diffMinimizeComments: Schema.NullOr(Schema.Boolean),
});

type PreferenceRow = typeof PreferenceRowSchema.Type;

function diffDisplayOf(row: PreferenceRow): Partial<Record<DiffDisplayField, string | boolean>> {
  return Object.fromEntries(
    DIFF_DISPLAY_FIELDS.flatMap((field) => (row[field] === null ? [] : [[field, row[field]]])),
  );
}

function snapshotOf(row: PreferenceRow): AccountPreferencesRow {
  const introsSeen = introsSeenUnion(row.introsSeen ?? undefined, undefined);
  const tipsSeen = tipsSeenUnion(row.tipsSeen ?? undefined, undefined);

  return {
    preferences:
      accountPreferencesFromStored({
        ...(row.linkOpen ? { linkOpen: row.linkOpen } : undefined),
        ...(row.pullRequestOpen ? { pullRequestOpen: row.pullRequestOpen } : undefined),
        ...(row.agentEnter ? { agentEnter: row.agentEnter } : undefined),
        ...(row.commitAuthor ? { commitAuthor: row.commitAuthor } : undefined),
        ...(row.agentPermissionMode ? { agentPermissionMode: row.agentPermissionMode } : undefined),
        ...(row.workingStyle ? { workingStyle: row.workingStyle } : undefined),
        ...(row.setupFinished === null ? undefined : { setupFinished: row.setupFinished }),
        ...(row.setupPlace ? { setupPlace: row.setupPlace } : undefined),
        ...(row.soundWhen ? { soundWhen: row.soundWhen } : undefined),
        ...(row.completionSound ? { completionSound: row.completionSound } : undefined),
        ...(row.askSound ? { askSound: row.askSound } : undefined),
        ...(row.voice ? { voice: row.voice } : undefined),
        ...(row.turnNotifications === null
          ? undefined
          : { turnNotifications: row.turnNotifications }),
        ...(row.onboardingSurvey ? { onboardingSurvey: row.onboardingSurvey } : undefined),
        ...(introsSeen === undefined ? undefined : { introsSeen }),
        ...(tipsSeen === undefined ? undefined : { tipsSeen }),
        ...(row.githubWakesOff ? { githubWakesOff: row.githubWakesOff } : undefined),
        ...(row.newAgentServersOff ? { newAgentServersOff: row.newAgentServersOff } : undefined),
        ...(row.workspaceOrder ? { workspaceOrder: row.workspaceOrder } : undefined),
        ...(row.inbox === null ? undefined : { inbox: row.inbox }),
        ...diffDisplayOf(row),
      }) ?? {},
    agent: storedAgentChoice(row),
    chaptersModel: chaptersModelFrom(row.chaptersModel),
    experiments: experimentChoicesFrom(row.experiments ?? undefined) ?? NO_EXPERIMENTS,
    updatedAt: row.updatedAt ?? undefined,
  };
}

const findPreference = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: PreferenceRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(PREFERENCE_COLUMNS)
        .from(accountPreference)
        .where(eq(accountPreference.userId, userId))
        .limit(1),
    ),
});

const MEMBER_PREFERENCE_COLUMNS = {
  agentModel: workspaceMemberPreference.agentModel,
  agentEffort: workspaceMemberPreference.agentEffort,
  agentContextWindow: workspaceMemberPreference.agentContextWindow,
  agentPermissionMode: workspaceMemberPreference.agentPermissionMode,
  workingStyle: workspaceMemberPreference.workingStyle,
  voice: workspaceMemberPreference.voice,
};

const MemberPreferenceRowSchema = Schema.Struct({
  agentModel: Schema.NullOr(Schema.String),
  agentEffort: Schema.NullOr(Schema.String),
  agentContextWindow: Schema.NullOr(contextWindowSchema),
  agentPermissionMode: Schema.NullOr(Schema.String),
  workingStyle: Schema.NullOr(Schema.String),
  voice: Schema.NullOr(Schema.String),
});

type MemberPreferenceRow = typeof MemberPreferenceRowSchema.Type;

const NO_MEMBER_PREFERENCE: MemberPreferenceRow = {
  agentModel: null,
  agentEffort: null,
  agentContextWindow: null,
  agentPermissionMode: null,
  workingStyle: null,
  voice: null,
};

const MemberKeySchema = Schema.Struct({ userId: Schema.String, workspaceId: Schema.String });

const findMemberPreference = SqlSchema.findOneOption({
  Request: MemberKeySchema,
  Result: MemberPreferenceRowSchema,
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .select(MEMBER_PREFERENCE_COLUMNS)
        .from(workspaceMemberPreference)
        .where(
          and(
            eq(workspaceMemberPreference.organizationId, workspaceId),
            eq(workspaceMemberPreference.userId, userId),
          ),
        )
        .limit(1),
    ),
});

function accountWideOf(row: PreferenceRow): AccountWidePreferencesRow {
  const { agent: _agent, ...snapshot } = snapshotOf({ ...row, ...NO_MEMBER_PREFERENCE });

  return snapshot;
}

export function readAccountPreferences(
  userId: string,
): Effect.Effect<AccountWidePreferencesRow | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(
    findPreference(userId),
    Option.match({ onNone: () => undefined, onSome: accountWideOf }),
  );
}

const EMPTY_PREFERENCE_ROW: PreferenceRow = Schema.decodeUnknownSync(PreferenceRowSchema)(
  Object.fromEntries(Object.keys(PreferenceRowSchema.fields).map((key) => [key, null])),
);

export function readMemberPreferences(
  userId: string,
  workspaceId: string,
): Effect.Effect<AccountPreferencesRow | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(
    Effect.all([findPreference(userId), findMemberPreference({ userId, workspaceId })], {
      concurrency: "unbounded",
    }),
    ([account, member]) =>
      Option.isNone(account) && Option.isNone(member)
        ? undefined
        : snapshotOf({
            ...Option.getOrElse(account, () => EMPTY_PREFERENCE_ROW),
            ...Option.getOrElse(member, () => NO_MEMBER_PREFERENCE),
          }),
  );
}

export function accountExperimentOn(
  userId: string,
  experiment: AccountExperiment,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(
    readAccountPreferences(userId),
    (row) => row !== undefined && experimentOn(row.experiments, experiment),
  );
}

export function accountChaptersProvider(
  userId: string,
): Effect.Effect<ModelApiProvider, StoreFailure, DatabaseServices> {
  return Effect.map(readAccountPreferences(userId), (row) =>
    chaptersProviderOf(chaptersModelFrom(row?.chaptersModel)),
  );
}

const findAccess = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    role: Schema.NullOr(Schema.String),
    supportAccessUntil: Schema.NullOr(InstantColumnSchema),
  }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ role: user.role, supportAccessUntil: user.supportAccessUntil })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1),
    ),
});

export interface AccountAccessRow {
  readonly role: string | undefined;
  readonly supportAccessUntil: Date | undefined;
}

export function readAccountAccess(
  userId: string,
): Effect.Effect<AccountAccessRow, StoreFailure, DatabaseServices> {
  return Effect.map(findAccess(userId), (row) =>
    Option.match(row, {
      onNone: () => ({ role: undefined, supportAccessUntil: undefined }),
      onSome: ({ role, supportAccessUntil }) => ({
        role: role ?? undefined,
        supportAccessUntil: supportAccessUntil ?? undefined,
      }),
    }),
  );
}

const findCreatedAt = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ createdAt: InstantColumnSchema }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId)).limit(1),
    ),
});

export function readAccountCreatedAt(
  userId: string,
): Effect.Effect<Date | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findCreatedAt(userId), (row) =>
    Option.match(row, { onNone: () => undefined, onSome: ({ createdAt }) => createdAt }),
  );
}

const findCredit = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String, email: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1),
    ),
});

export function readAccountCredit(
  userId: string,
): Effect.Effect<{ name: string; email: string } | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findCredit(userId), Option.getOrUndefined);
}

const PreferenceWriteSchema = Schema.Struct({
  userId: Schema.String,
  linkOpen: Schema.optionalKey(Schema.Literals(LINK_OPEN_LIST)),
  pullRequestOpen: Schema.optionalKey(Schema.Literals(PULL_REQUEST_OPEN_LIST)),
  agentEnter: Schema.optionalKey(Schema.Literals(AGENT_ENTER_LIST)),
  commitAuthor: Schema.optionalKey(Schema.Literals(COMMIT_AUTHOR_LIST)),
  agentPermissionMode: Schema.optionalKey(Schema.Literals(PERMISSION_MODE_LIST)),
  workingStyle: Schema.optionalKey(Schema.Literals(WORKING_STYLE_LIST)),
  setupFinished: Schema.optionalKey(Schema.Boolean),
  setupPlace: Schema.optionalKey(Schema.String),
  soundWhen: Schema.optionalKey(Schema.Literals(SOUND_WHEN_LIST)),
  completionSound: Schema.optionalKey(Schema.Literals(COMPLETION_SOUNDS)),
  askSound: Schema.optionalKey(Schema.Literals(COMPLETION_SOUNDS)),
  voice: Schema.optionalKey(LiveVoiceSchema),
  turnNotifications: Schema.optionalKey(Schema.Boolean),
  onboardingSurvey: Schema.optionalKey(Schema.String),
  introsSeen: Schema.optionalKey(Schema.String),
  tipsSeen: Schema.optionalKey(Schema.String),
  githubWakesOff: Schema.optionalKey(Schema.String),
  newAgentServersOff: Schema.optionalKey(Schema.String),
  workspaceOrder: Schema.optionalKey(Schema.String),
  inbox: Schema.optionalKey(Schema.Boolean),
  lineNumbers: Schema.optionalKey(Schema.Boolean),
  wordWrap: Schema.optionalKey(Schema.Boolean),
  diffLayout: Schema.optionalKey(Schema.String),
  diffIndicators: Schema.optionalKey(Schema.String),
  inlineDiff: Schema.optionalKey(Schema.String),
  diffBackgrounds: Schema.optionalKey(Schema.Boolean),
  diffDarkTheme: Schema.optionalKey(Schema.String),
  diffLightTheme: Schema.optionalKey(Schema.String),
  diffFont: Schema.optionalKey(Schema.String),
  diffLigatures: Schema.optionalKey(Schema.Boolean),
  diffMinimizeComments: Schema.optionalKey(Schema.Boolean),
  agent: Schema.optionalKey(
    Schema.Struct({
      model: Schema.String,
      effort: Schema.String,
      contextWindow: Schema.optionalKey(contextWindowSchema),
    }),
  ),
  chaptersModel: Schema.optionalKey(Schema.Literals(CHAPTERS_PICK_LIST)),
  experiments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  updatedAt: Schema.optionalKey(Schema.Date),
});

type PreferenceWrite = typeof PreferenceWriteSchema.Type;

function writtenColumns(write: PreferenceWrite) {
  const { userId: _userId, agent, ...parts } = write;

  return {
    ...parts,
    ...(agent === undefined
      ? undefined
      : {
          agentModel: agent.model,
          agentEffort: agent.effort,
          agentContextWindow: agent.contextWindow ?? null,
        }),
  };
}

const SEEN_IDS_STORED_MAX = 64;

function seenIdsUnionSql(column: AnyPgColumn, written: string) {
  return sql`(select jsonb_agg(id order by id)::text from (select id from (select jsonb_array_elements_text(coalesce(${column}, '[]')::jsonb) as id union select jsonb_array_elements_text(${written}::jsonb)) as merged order by id limit ${SEEN_IDS_STORED_MAX}) as ids)`;
}

const upsertPreference = SqlSchema.findOne({
  Request: PreferenceWriteSchema,
  Result: Schema.Struct({ ...PreferenceRowSchema.fields, txid: Schema.String }),
  execute: (write) => {
    const columns = writtenColumns(write);

    const merged = {
      ...columns,
      ...(write.experiments === undefined
        ? undefined
        : {
            experiments: sql`coalesce(${accountPreference.experiments}, '{}'::jsonb) || ${JSON.stringify(write.experiments)}::jsonb`,
          }),
      ...(write.introsSeen === undefined
        ? undefined
        : { introsSeen: seenIdsUnionSql(accountPreference.introsSeen, write.introsSeen) }),
      ...(write.tipsSeen === undefined
        ? undefined
        : { tipsSeen: seenIdsUnionSql(accountPreference.tipsSeen, write.tipsSeen) }),
    };

    return Database.use((db) =>
      db
        .insert(accountPreference)
        .values({ userId: write.userId, ...columns })
        .onConflictDoUpdate({ target: accountPreference.userId, set: merged })
        .returning({ ...PREFERENCE_COLUMNS, txid: CURRENT_TXID }),
    );
  },
});

const MemberPreferenceWriteSchema = Schema.Struct({
  userId: Schema.String,
  workspaceId: Schema.String,
  agentPermissionMode: Schema.optionalKey(Schema.Literals(PERMISSION_MODE_LIST)),
  workingStyle: Schema.optionalKey(Schema.Literals(WORKING_STYLE_LIST)),
  voice: Schema.optionalKey(LiveVoiceSchema),
  agentModel: Schema.optionalKey(Schema.String),
  agentEffort: Schema.optionalKey(Schema.String),
  agentContextWindow: Schema.optionalKey(Schema.NullOr(contextWindowSchema)),
  updatedAt: Schema.Date,
});

const upsertMemberPreference = SqlSchema.void({
  Request: MemberPreferenceWriteSchema,
  execute: ({ userId, workspaceId, ...columns }) =>
    Database.use((db) =>
      db
        .insert(workspaceMemberPreference)
        .values({ organizationId: workspaceId, userId, ...columns })
        .onConflictDoUpdate({
          target: [workspaceMemberPreference.organizationId, workspaceMemberPreference.userId],
          set: columns,
        }),
    ),
});

function memberColumnsOf(write: AccountPreferencesWrite) {
  const { agentPermissionMode, workingStyle, voice, agent } = write;

  return {
    ...(agentPermissionMode === undefined ? undefined : { agentPermissionMode }),
    ...(workingStyle === undefined ? undefined : { workingStyle }),
    ...(voice === undefined ? undefined : { voice }),
    ...(agent === undefined
      ? undefined
      : {
          agentModel: agent.model,
          agentEffort: agent.effort,
          agentContextWindow: agent.contextWindow ?? null,
        }),
  };
}

export type AccountWidePreferencesWrite = Omit<
  AccountPreferencesWrite,
  WorkspacePreferenceKey | "agent"
>;

export function accountWideWrite(
  write: AccountPreferencesWrite,
): AccountWidePreferencesWrite | undefined {
  const { agentPermissionMode, workingStyle, voice, agent, ...rest } = write;

  return agentPermissionMode === undefined &&
    workingStyle === undefined &&
    voice === undefined &&
    agent === undefined
    ? rest
    : undefined;
}

const keptAccountRow = (userId: string, write: AccountPreferencesWrite) =>
  Effect.gen(function* () {
    const updatedAt = yield* DateTime.nowAsDate;

    const { preferences, ...parts } = write;

    const stored: PreferenceWrite = {
      userId,
      ...parts,
      ...(preferences === undefined ? undefined : { updatedAt }),
    };

    const row = yield* upsertPreference(stored).pipe(
      Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
    );

    return { row, updatedAt };
  });

export function writeAccountPreferences(
  userId: string,
  write: AccountWidePreferencesWrite,
): Effect.Effect<
  AccountWidePreferencesRow & { readonly txid: string },
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(keptAccountRow(userId, write), ({ row: { txid, ...row } }) => ({
    ...accountWideOf(row),
    txid,
  }));
}

export function writeMemberPreferences(
  userId: string,
  workspaceId: string,
  write: AccountPreferencesWrite,
): Effect.Effect<AccountPreferencesWritten, StoreFailure, DatabaseServices> {
  return inTransaction(
    Effect.gen(function* () {
      const { row, updatedAt } = yield* keptAccountRow(userId, write);

      const member = memberColumnsOf(write);

      if (Object.keys(member).length > 0) {
        yield* upsertMemberPreference({ userId, workspaceId, ...member, updatedAt });
      }

      const scoped = yield* findMemberPreference({ userId, workspaceId });
      const { txid, ...account } = row;

      return {
        ...snapshotOf({ ...account, ...Option.getOrElse(scoped, () => NO_MEMBER_PREFERENCE) }),
        txid,
      };
    }),
  );
}

export const lockAccount = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("no key update"),
    ),
});

export const findUserName = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1),
    ),
});
