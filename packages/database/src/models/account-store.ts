import { storedAgentChoice } from "@repo/features/account-preferences-live";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { type ChaptersPick, chaptersModelFrom } from "@repo/features/chapters-model-choice";
import type { LinkOpen } from "@repo/features/link-open";
import type { ModelChoice } from "@repo/features/models-wire";
import type { UsageDisplayMode } from "@repo/features/usage-display";
import type { LiveVoice } from "@repo/features/voices";
import {
  type AccountPreferences,
  type AgentEnter,
  accountPreferencesFromStored,
  type CommitAuthor,
  type DiffDisplayField,
  type ExperimentChoices,
  experimentChoicesFrom,
  NO_EXPERIMENTS,
  type PullRequestOpen,
  SEEN_IDS_MAX,
  type SoundWhen,
  seenIdsUnion,
  type WorkingStyle,
} from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRow, findRowOption, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID } from "../core/txid.js";
import {
  jsonMerged,
  MemberPreferencesSchema,
  type UserPreferences,
  UserPreferencesSchema,
} from "../preferences-json.js";
import { member, user } from "../schemas/auth.js";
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
  usageInSidebar?: boolean;
  usageDisplayMode?: UsageDisplayMode;
  pinnedUsageWindows?: string;
  usageProviderOrder?: string;
  inbox?: boolean;
  developerMode?: boolean;
  agent?: ModelChoice;
  chaptersModel?: ChaptersPick;
  experiments?: ExperimentChoices;
}

export type AccountSeamEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const PREFERENCE_COLUMNS = { preferences: user.preferences };

const PREFERENCE_DECODERS = { preferences: UserPreferencesSchema };

type StoredPreferences = Omit<UserPreferences, "viewChoices" | "allowedCommands">;

interface KeptByOtherStores {
  readonly viewChoices?: object;
  readonly allowedCommands?: object;
}

function chosenOf({
  viewChoices: _viewChoices,
  allowedCommands: _allowedCommands,
  ...chosen
}: StoredPreferences & KeptByOtherStores): StoredPreferences | undefined {
  return Object.keys(chosen).length === 0 ? undefined : chosen;
}

const findPreference = findRowOption({
  Request: Schema.String,
  decode: PREFERENCE_DECODERS,
  execute: (userId) =>
    Database.use((db) =>
      db.select(PREFERENCE_COLUMNS).from(user).where(eq(user.id, userId)).limit(1),
    ),
});

type MemberPreferences = typeof MemberPreferencesSchema.Type;

const readChosen = (userId: string) =>
  Effect.map(
    findPreference(userId),
    Option.match({ onNone: () => undefined, onSome: ({ preferences }) => chosenOf(preferences) }),
  );

function snapshotOf(
  { updatedAt, introsSeen, tipsSeen, ...stored }: StoredPreferences,
  memberPreferences: MemberPreferences,
): AccountPreferencesRow {
  const scoped = memberPreferenceOf(memberPreferences);
  const { agentPermissionMode, workingStyle, voice } = scoped;

  return {
    preferences:
      accountPreferencesFromStored({
        ...stored,
        introsSeen: seenIdsUnion(introsSeen, undefined) ?? null,
        tipsSeen: seenIdsUnion(tipsSeen, undefined) ?? null,
        agentPermissionMode,
        workingStyle,
        voice,
      }) ?? {},
    agent: storedAgentChoice(scoped),
    chaptersModel: chaptersModelFrom(stored.chaptersModel),
    experiments: experimentChoicesFrom(stored.experiments) ?? NO_EXPERIMENTS,
    updatedAt,
  };
}

const NO_MEMBER_PREFERENCE = {
  agentModel: null,
  agentEffort: null,
  agentContextWindow: null,
  agentPermissionMode: null,
  workingStyle: null,
  voice: null,
};

function memberPreferenceOf({ updatedAt: _updatedAt, ...choices }: MemberPreferences) {
  return { ...NO_MEMBER_PREFERENCE, ...choices };
}

const MemberKeySchema = Schema.Struct({ userId: Schema.String, workspaceId: Schema.String });

type MemberPreferenceRow = RowOf<typeof findMemberPreference>;

const NO_MEMBERSHIP: MemberPreferenceRow = { preferences: {} };

const MEMBER_PREFERENCE_DECODERS = { preferences: MemberPreferencesSchema };

const findMemberPreference = findRowOption({
  Request: MemberKeySchema,
  decode: MEMBER_PREFERENCE_DECODERS,
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({ preferences: member.preferences })
        .from(member)
        .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)))
        .limit(1),
    ),
});

function accountWideOf(stored: StoredPreferences): AccountWidePreferencesRow {
  const { agent: _agent, ...snapshot } = snapshotOf(stored, {});

  return snapshot;
}

export function readAccountPreferences(
  db: MemberDatabase,
): Effect.Effect<AccountWidePreferencesRow | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(readChosen(db.userId), (stored) =>
    stored === undefined ? undefined : accountWideOf(stored),
  );
}

export function readMemberPreferences(
  db: MemberDatabase,
  workspaceId: string,
): Effect.Effect<AccountPreferencesRow | undefined, StoreFailure, DatabaseServices> {
  const { userId } = db;

  return Effect.map(
    Effect.all([readChosen(userId), findMemberPreference({ userId, workspaceId })], {
      concurrency: "unbounded",
    }),
    ([stored, scoped]) => {
      const { preferences } = Option.getOrElse(scoped, () => NO_MEMBERSHIP);

      return stored === undefined && Object.keys(preferences).length === 0
        ? undefined
        : snapshotOf(stored ?? {}, preferences);
    },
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
  db: MemberDatabase,
): Effect.Effect<AccountAccessRow, StoreFailure, DatabaseServices> {
  return Effect.map(findAccess(db.userId), (row) =>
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
  db: MemberDatabase,
): Effect.Effect<Date | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findCreatedAt(db.userId), (row) =>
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
  db: MemberDatabase,
): Effect.Effect<{ name: string; email: string } | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(findCredit(db.userId), Option.getOrUndefined);
}

function seenIdsUnionSql(key: "introsSeen" | "tipsSeen", written: string) {
  return sql`jsonb_build_object(${key}::text, (select jsonb_agg(id order by id)::text from (select id from (select jsonb_array_elements_text(coalesce(${user.preferences} ->> ${key}::text, '[]')::jsonb) as id union select jsonb_array_elements_text(${written}::jsonb)) as merged order by id limit ${SEEN_IDS_MAX}) as ids))`;
}

const mergePreference = findRow({
  Request: Schema.Struct({ userId: Schema.String, write: UserPreferencesSchema }),
  decode: PREFERENCE_DECODERS,
  execute: ({ userId, write: { experiments, introsSeen, tipsSeen, ...keys } }) => {
    const plain = jsonMerged(user.preferences, [], keys);

    const merged = [
      experiments === undefined ? plain : jsonMerged(plain, ["experiments"], experiments),
      ...(introsSeen === undefined ? [] : [seenIdsUnionSql("introsSeen", introsSeen)]),
      ...(tipsSeen === undefined ? [] : [seenIdsUnionSql("tipsSeen", tipsSeen)]),
    ];

    return Database.use((db) =>
      db
        .update(user)
        .set({ preferences: sql.join(merged, sql` || `) })
        .where(eq(user.id, userId))
        .returning({ ...PREFERENCE_COLUMNS, txid: CURRENT_TXID }),
    );
  },
});

const mergeMemberPreference = findRow({
  Request: Schema.Struct({
    ...MemberKeySchema.fields,
    preferences: MemberPreferencesSchema,
  }),
  decode: MEMBER_PREFERENCE_DECODERS,
  execute: ({ userId, workspaceId, preferences }) =>
    Database.use((db) =>
      db
        .update(member)
        .set({ preferences: jsonMerged(member.preferences, [], preferences) })
        .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)))
        .returning({ preferences: member.preferences }),
    ),
});

function memberChoicesOf(write: AccountPreferencesWrite): MemberPreferences {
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

const keptPreferences = (userId: string, write: AccountPreferencesWrite) =>
  Effect.gen(function* () {
    const updatedAt = yield* DateTime.nowAsDate;

    const { preferences, agent: _agent, ...parts } = write;

    const { preferences: stored, txid } = yield* mergePreference({
      userId,
      write: {
        ...parts,
        ...memberChoicesOf(write),
        ...(preferences === undefined ? undefined : { updatedAt }),
      },
    }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));

    return { stored, txid, updatedAt };
  });

export function writeAccountPreferences(
  db: MemberDatabase,
  write: AccountWidePreferencesWrite,
): Effect.Effect<
  AccountWidePreferencesRow & { readonly txid: string },
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(keptPreferences(db.userId, write), ({ stored, txid }) => ({
    ...accountWideOf(stored),
    txid,
  }));
}

export function writeMemberPreferences(
  db: MemberDatabase,
  workspaceId: string,
  write: AccountPreferencesWrite,
): Effect.Effect<AccountPreferencesWritten, StoreFailure, DatabaseServices> {
  const { userId } = db;

  return inTransaction(
    Effect.gen(function* () {
      const { stored, txid, updatedAt } = yield* keptPreferences(userId, write);

      const choices = memberChoicesOf(write);

      const { preferences } =
        Object.keys(choices).length > 0
          ? yield* mergeMemberPreference({
              userId,
              workspaceId,
              preferences: { ...choices, updatedAt },
            }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)))
          : Option.getOrElse(
              yield* findMemberPreference({ userId, workspaceId }),
              () => NO_MEMBERSHIP,
            );

      return {
        ...snapshotOf(stored, preferences),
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
      db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update"),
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
