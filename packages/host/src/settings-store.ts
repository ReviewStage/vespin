import {
  ACCOUNT_STATUS,
  type AccountProvider,
  type AccountSnapshot,
  isAccountProvider,
} from "@repo/credentials/snapshot";
import { type ModelsAnswer, modelsAnswerSchema } from "@repo/features/models-wire";
import type { AppSettings, SettingsUpdateResult } from "@repo/settings/wire";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireArray,
  isWireNumber,
  isWireString,
  wireRecord as readWireRecord,
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { declareReader } from "@repo/wire/effect";
import {
  Data,
  Deferred,
  Effect,
  Exit,
  Option,
  Result,
  Schema,
  Semaphore,
  type Types,
} from "effect";
import { Base64 } from "effect/encoding";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import { readSettingsFileText, writeSettingsFileAtomic } from "./effect/settings-store-io.js";

export type { StoredAccount } from "@repo/credentials";

import type { AccountWrite, StoredAccount } from "@repo/credentials";
import { vaultText, vaultTokensFor } from "@repo/credentials/vault-tokens";
import {
  ACCOUNT_PREFERENCE_FIELDS,
  type AccountPreferenceField,
  type AccountPreferences,
  APP_SETTING_FIELDS,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  type AppSettingValue,
  accountPreferencesFromStored,
  DIFF_DISPLAY_FIELDS,
  type ExperimentChoices,
  experimentChoicesFrom,
  NO_EXPERIMENTS,
  type StoredAppSettings,
  WORKSPACE_PREFERENCE_FIELDS,
} from "@repo/settings";

const SETTINGS_FILE_VERSION = 2;

const SETTINGS_FIELD = {
  ACCOUNT: "account",
  ACCOUNT_PREFERENCES_SYNC: "accountPreferencesSync",
  EXPERIMENTS: "experiments",
  MODELS: "models",
  PRODUCT_EVENT_DAYS: "productEventDays",
  VERSION: "version",
  WORKSPACE_PREFERENCES: "workspacePreferences",
} as const;

const STORED_API_KEYS_FIELD = "apiKeys";

export interface SecretCipher {
  readonly isAvailable: Effect.Effect<boolean>;
  readonly encrypt: (plainText: string) => Effect.Effect<Uint8Array, EncryptedStorageUnavailable>;
  readonly decrypt: (cipherText: Uint8Array) => Effect.Effect<string, EncryptedStorageUnavailable>;
}

export interface TokenVault {
  readonly read: Effect.Effect<string | undefined>;
  readonly write: (tokens: string) => Effect.Effect<void, EncryptedStorageUnavailable>;
  readonly clear: Effect.Effect<void>;
  readonly changedElsewhere?: (heard: () => void) => () => void;
}

export const TOKENS_IN_VAULT = "token-vault";

export interface SettingsStoreOptions {
  directory: () => string;
  cipher: SecretCipher | undefined;
  tokenVault?: TokenVault;
  packaged?: boolean;
  sessionAccountEmail?: () => Effect.Effect<string | undefined>;
  fileSystem: FileSystem.FileSystem;
  path: Path.Path;
  writer?: string;
}

const SETTINGS_FIELD_NODE = {
  type: "object",
  properties: {},
  required: [],
  additionalProperties: false,
} as const;

function settingsField<Value>(read: (value: UnparsedWireValue) => Value) {
  return declareReader<Value>((value) => ({ ok: true, value: read(value) }), SETTINGS_FIELD_NODE);
}

const ABSENT = Effect.succeed(undefined);

interface PersistedAccount {
  tokenCipher: string;
  id?: string;
  email: string;
  name?: string;
  pictureUrl?: string;
  provider: AccountProvider;
}

function openedAccount(account: PersistedAccount, tokens: AccountTokens): StoredAccount {
  return {
    ...tokens,
    ...(account.id ? { id: account.id } : undefined),
    email: account.email,
    ...(account.name ? { name: account.name } : undefined),
    ...(account.pictureUrl ? { pictureUrl: account.pictureUrl } : undefined),
    provider: account.provider,
  };
}

function accountTokens(account: StoredAccount): AccountTokens {
  const { accessToken, accessTokenExpiresAt, refreshToken, sessionToken } = account;

  return {
    accessToken,
    ...(accessTokenExpiresAt === undefined ? undefined : { accessTokenExpiresAt }),
    refreshToken,
    ...(sessionToken ? { sessionToken } : undefined),
  };
}

function storedAccount(value: UnparsedWireValue): PersistedAccount | undefined {
  if (!isRecord(value)) return undefined;
  const account = value;

  if (
    !isWireString(account.tokenCipher) ||
    !account.tokenCipher ||
    !isWireString(account.email) ||
    !account.email ||
    !isAccountProvider(account.provider)
  ) {
    return undefined;
  }

  return {
    tokenCipher: account.tokenCipher,
    ...(isWireString(account.id) && account.id ? { id: account.id } : undefined),
    email: account.email,
    ...(isWireString(account.name) && account.name ? { name: account.name } : undefined),
    ...(isWireString(account.pictureUrl) && account.pictureUrl
      ? { pictureUrl: account.pictureUrl }
      : undefined),
    provider: account.provider,
  };
}

function storedSettingCodecs<
  Table extends {
    readonly [field: string]: { readonly guard: (value: UnparsedWireValue) => { value: unknown } };
  },
>(
  table: Table,
): {
  readonly [Field in keyof Table]: Schema.Codec<
    ReturnType<Table[Field]["guard"]>["value"],
    UnparsedWireValue
  >;
} {
  const codecs: { readonly [field: string]: Schema.Top } = Object.fromEntries(
    Object.entries(table).map(([field, setting]) => [
      field,
      settingsField((value) => setting.guard(value).value).pipe(Schema.withDecodingDefault(ABSENT)),
    ]),
  );

  // SAFETY: each key's codec reads through that key's own guard, so the pairing the
  // mapped type states is the one built here; `Object.fromEntries` alone cannot say so.
  return codecs as {
    readonly [Field in keyof Table]: Schema.Codec<
      ReturnType<Table[Field]["guard"]>["value"],
      UnparsedWireValue
    >;
  };
}

const storedSettingFields = storedSettingCodecs(APP_SETTING_SCHEMA);

function storedSettingsFromPersisted(persisted: PersistedSettings): StoredAppSettings {
  const entries = Object.fromEntries(APP_SETTING_FIELDS.map((field) => [field, persisted[field]]));

  // SAFETY: APP_SETTING_FIELDS copies every StoredAppSettings member and no persistence metadata.
  return entries as StoredAppSettings;
}

function sameAccountPreferenceValue(current: UnparsedWireValue, next: UnparsedWireValue): boolean {
  return JSON.stringify(current) === JSON.stringify(next);
}

function accountPreferenceWithLocalChanges(
  remote: UnparsedWireValue,
  current: UnparsedWireValue,
  expected: UnparsedWireValue,
): UnparsedWireValue {
  return sameAccountPreferenceValue(current, expected) ? remote : current;
}

function accountPreferencesWithLocalChanges(
  remote: AccountPreferences,
  current: AccountPreferences,
  expected: AccountPreferences,
): AccountPreferences {
  const settings: Record<string, WireValue> = {};

  for (const field of ACCOUNT_PREFERENCE_FIELDS) {
    // SAFETY: AccountPreferenceField selects JSON-compatible account preference values.
    const value = accountPreferenceWithLocalChanges(
      remote[field] as UnparsedWireValue,
      current[field] as UnparsedWireValue,
      expected[field] as UnparsedWireValue,
    );

    if (value !== undefined) settings[field] = value;
  }

  return accountPreferencesFromStored(settings) ?? {};
}

function accountPreferencesFromPersisted(persisted: PersistedSettings): AccountPreferences {
  const settings: Record<string, WireValue> = {};

  for (const field of ACCOUNT_PREFERENCE_FIELDS) {
    // SAFETY: AccountPreferenceField selects JSON-compatible stored app settings.
    const value = persisted[field] as UnparsedWireValue;

    if (value !== undefined) settings[field] = value;
  }

  return accountPreferencesFromStored(settings) ?? {};
}

interface PersistedAccountPreferencesSync {
  accountEmail: string;
  preferences: AccountPreferences;
  fields?: readonly AccountPreferenceField[];
}

const FIELDS_BEFORE_COVERAGE: readonly AccountPreferenceField[] = ACCOUNT_PREFERENCE_FIELDS.filter(
  (field) => !DIFF_DISPLAY_FIELDS.some((diff) => diff === field),
);

function coveredFields(value: UnparsedWireValue): readonly AccountPreferenceField[] {
  if (!isWireArray(value)) return FIELDS_BEFORE_COVERAGE;

  return ACCOUNT_PREFERENCE_FIELDS.filter((field) => value.includes(field));
}

function storedAccountPreferencesSync(
  value: UnparsedWireValue,
): PersistedAccountPreferencesSync | undefined {
  const held = readWireRecord(value);

  if (!held || !isWireString(held.accountEmail) || !held.accountEmail) return undefined;
  const storedPreferences = readWireRecord(held.preferences);

  if (!storedPreferences) return undefined;
  const preferences = accountPreferencesFromStored(storedPreferences);

  if (preferences === undefined) return undefined;

  return { accountEmail: held.accountEmail, preferences, fields: coveredFields(held.fields) };
}

function baselineOver(
  sync: PersistedAccountPreferencesSync,
  local: AccountPreferences,
): AccountPreferences {
  const covered = sync.fields ?? FIELDS_BEFORE_COVERAGE;
  const uncovered = ACCOUNT_PREFERENCE_FIELDS.filter((field) => !covered.includes(field));
  const synced = { ...sync.preferences };

  for (const field of uncovered) delete synced[field];

  // SAFETY: each entry is this device's own value of an account preference, read by its guard.
  const own = Object.fromEntries(
    uncovered.flatMap((field) => (local[field] === undefined ? [] : [[field, local[field]]])),
  ) as AccountPreferences;

  return { ...synced, ...own };
}

interface PersistedWorkspacePreferences {
  accountEmail: string;
  shown: string;
  byWorkspace: Readonly<Record<string, AccountPreferences>>;
}

function workspacePreferencesOf(preferences: AccountPreferences): AccountPreferences {
  // SAFETY: each entry is one of the record's own workspace-scoped values, kept as read.
  return Object.fromEntries(
    WORKSPACE_PREFERENCE_FIELDS.flatMap((field) =>
      preferences[field] === undefined ? [] : [[field, preferences[field]]],
    ),
  ) as AccountPreferences;
}

function withWorkspacePreferences(
  preferences: AccountPreferences,
  scoped: AccountPreferences,
): AccountPreferences {
  const accountWide = Object.fromEntries(
    Object.entries(preferences).filter(
      ([field]) => !WORKSPACE_PREFERENCE_FIELDS.some((scopedField) => scopedField === field),
    ),
  );

  // SAFETY: the account-wide entries are kept as read and the scoped ones come from a parsed record.
  return { ...accountWide, ...workspacePreferencesOf(scoped) } as AccountPreferences;
}

function storedWorkspacePreferences(
  value: UnparsedWireValue,
): PersistedWorkspacePreferences | undefined {
  const held = readWireRecord(value);

  if (!held || !isWireString(held.accountEmail) || !held.accountEmail) return undefined;

  if (!isWireString(held.shown) || !held.shown) return undefined;
  const byWorkspace: Record<string, AccountPreferences> = {};

  for (const [workspaceId, stored] of Object.entries(readWireRecord(held.byWorkspace) ?? {})) {
    const record = readWireRecord(stored);
    const preferences = record === undefined ? undefined : accountPreferencesFromStored(record);

    if (preferences !== undefined) byWorkspace[workspaceId] = workspacePreferencesOf(preferences);
  }

  return { accountEmail: held.accountEmail, shown: held.shown, byWorkspace };
}

interface PersistedExperiments {
  accountEmail: string;
  choices: ExperimentChoices;
}

function storedExperiments(value: UnparsedWireValue): PersistedExperiments | undefined {
  const held = readWireRecord(value);

  if (!held || !isWireString(held.accountEmail) || !held.accountEmail) return undefined;
  const choices = experimentChoicesFrom(held.choices);

  return choices === undefined ? undefined : { accountEmail: held.accountEmail, choices };
}

interface KeptModelsKey {
  readonly userId: string;
  readonly workspaceId: string;
}

interface PersistedModels {
  accountEmail: string;
  userId: string;
  workspaceId: string;
  answer: ModelsAnswer;
}

const decodeModelsAnswer = Schema.decodeUnknownOption(modelsAnswerSchema);

function storedModels(value: UnparsedWireValue): PersistedModels | undefined {
  const held = readWireRecord(value);

  if (!held || !isWireString(held.accountEmail) || !held.accountEmail) return undefined;

  if (!isWireString(held.userId) || !held.userId) return undefined;

  if (!isWireString(held.workspaceId) || !held.workspaceId) return undefined;
  const answer = decodeModelsAnswer(held.answer);

  return Option.isNone(answer)
    ? undefined
    : {
        accountEmail: held.accountEmail,
        userId: held.userId,
        workspaceId: held.workspaceId,
        answer: answer.value,
      };
}

export interface KeptProductEventDay {
  readonly name: string;
  readonly discriminator: string;
  readonly account: string;
  readonly day: string;
}

type ProductEventDays = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>
>;

function productEventDayEntries(days: ProductEventDays | undefined): KeptProductEventDay[] {
  const entries: KeptProductEventDay[] = [];

  for (const [name, byDiscriminator] of Object.entries(days ?? {})) {
    for (const [discriminator, byAccount] of Object.entries(byDiscriminator)) {
      for (const [account, day] of Object.entries(byAccount)) {
        entries.push({ name, discriminator, account, day });
      }
    }
  }

  return entries;
}

function productEventDaysFrom(entries: readonly KeptProductEventDay[]): ProductEventDays {
  const byName = new Map<string, Map<string, Map<string, string>>>();

  for (const { name, discriminator, account, day } of entries) {
    const byDiscriminator = byName.get(name) ?? new Map<string, Map<string, string>>();
    const byAccount = byDiscriminator.get(discriminator) ?? new Map<string, string>();
    byAccount.set(account, day);
    byDiscriminator.set(discriminator, byAccount);
    byName.set(name, byDiscriminator);
  }

  return Object.fromEntries(
    [...byName].map(([name, byDiscriminator]) => [
      name,
      Object.fromEntries(
        [...byDiscriminator].map(([discriminator, byAccount]) => [
          discriminator,
          Object.fromEntries(byAccount),
        ]),
      ),
    ]),
  );
}

function storedProductEventDays(value: UnparsedWireValue): ProductEventDays | undefined {
  const kept: KeptProductEventDay[] = [];

  for (const [name, byDiscriminator] of Object.entries(readWireRecord(value) ?? {})) {
    for (const [discriminator, byAccount] of Object.entries(
      readWireRecord(byDiscriminator) ?? {},
    )) {
      for (const [account, day] of Object.entries(readWireRecord(byAccount) ?? {})) {
        if (isWireString(day) && day) kept.push({ name, discriminator, account, day });
      }
    }
  }

  return kept.length === 0 ? undefined : productEventDaysFrom(kept);
}

const PersistedSettingsSchema = Schema.Struct({
  [SETTINGS_FIELD.VERSION]: settingsField((value) =>
    isWireNumber(value) ? value : SETTINGS_FILE_VERSION,
  ).pipe(Schema.withDecodingDefault(ABSENT)),
  [SETTINGS_FIELD.ACCOUNT]: Schema.optionalKey(settingsField(storedAccount)),
  [SETTINGS_FIELD.ACCOUNT_PREFERENCES_SYNC]: Schema.optionalKey(
    settingsField(storedAccountPreferencesSync),
  ),
  [SETTINGS_FIELD.EXPERIMENTS]: Schema.optionalKey(settingsField(storedExperiments)),
  [SETTINGS_FIELD.MODELS]: Schema.optionalKey(settingsField(storedModels)),
  [SETTINGS_FIELD.PRODUCT_EVENT_DAYS]: Schema.optionalKey(settingsField(storedProductEventDays)),
  [SETTINGS_FIELD.WORKSPACE_PREFERENCES]: Schema.optionalKey(
    settingsField(storedWorkspacePreferences),
  ),
  ...storedSettingFields,
});

export type PersistedSettings = Types.Mutable<typeof PersistedSettingsSchema.Type>;

const decodePersistedSettings = Schema.decodeUnknownSync(PersistedSettingsSchema);
const encodePersistedSettings = Schema.encodeSync(PersistedSettingsSchema);

const AccountTokensSchema = Schema.Struct({
  accessToken: Schema.String,
  accessTokenExpiresAt: Schema.optional(Schema.Number),
  refreshToken: Schema.String,
  sessionToken: Schema.optionalKey(Schema.String),
});

type AccountTokens = typeof AccountTokensSchema.Type;

const decodeAccountTokens = Schema.decodeUnknownResult(Schema.fromJsonString(AccountTokensSchema));

function heldTokenVault(vault: TokenVault): TokenVault {
  let held: string | undefined;
  let generation = 0;

  const misses = Semaphore.makeUnsafe(1);

  vault.changedElsewhere?.(() => {
    generation += 1;
    held = undefined;
  });

  const readCurrent: Effect.Effect<string | undefined> = Effect.suspend(() => {
    const begun = generation;

    return Effect.flatMap(vault.read, (text) => {
      if (generation !== begun) return readCurrent;
      held = text;

      return Effect.succeed(text);
    });
  });

  return {
    read: Effect.suspend(() =>
      held === undefined
        ? misses.withPermits(1)(
            Effect.suspend(() => (held === undefined ? readCurrent : Effect.succeed(held))),
          )
        : Effect.succeed(held),
    ),
    write: (tokens) =>
      Effect.onExit(vault.write(tokens), (exit) =>
        Effect.sync(() => {
          generation += 1;
          held = Exit.isSuccess(exit) ? tokens : undefined;
        }),
      ),
    clear: Effect.ensuring(
      vault.clear,
      Effect.sync(() => {
        generation += 1;
        held = undefined;
      }),
    ),
  };
}

function settledPersistedSettings(
  persisted: PersistedSettings,
  keepsOwnAccount = true,
): PersistedSettings {
  const {
    account,
    accountPreferencesSync,
    experiments,
    models,
    workspacePreferences,
    ...settings
  } = persisted;

  const keptFor = (section: { readonly accountEmail: string } | undefined) =>
    section !== undefined && (!keepsOwnAccount || section.accountEmail === account?.email);

  return {
    ...settings,
    ...(account ? { account } : undefined),
    ...(keptFor(accountPreferencesSync) ? { accountPreferencesSync } : undefined),
    ...(keptFor(experiments) ? { experiments } : undefined),
    ...(keptFor(models) ? { models } : undefined),
    ...(keptFor(workspacePreferences) ? { workspacePreferences } : undefined),
  };
}

function experimentsOf(
  persisted: PersistedSettings,
  accountEmail: string | undefined,
): ExperimentChoices {
  const { experiments } = persisted;

  return accountEmail !== undefined && experiments?.accountEmail === accountEmail
    ? experiments.choices
    : NO_EXPERIMENTS;
}

type AccountEmailOf = (persisted: PersistedSettings) => string | undefined;

const STORED_ACCOUNT_EMAIL: AccountEmailOf = (persisted) => persisted.account?.email;

const DECLARED_SETTINGS_FIELDS: ReadonlySet<string> = new Set(
  Object.keys(PersistedSettingsSchema.fields),
);

function carriedSettingsFields(source: string): WireRecord {
  const parsed = Result.try(() => JSON.parse(source));

  if (Result.isFailure(parsed) || !isRecord(parsed.success)) return {};

  return Object.fromEntries(
    Object.entries(parsed.success).filter(([field]) => !DECLARED_SETTINGS_FIELDS.has(field)),
  );
}

function defaultPersistedSettings(): PersistedSettings {
  return settledPersistedSettings(decodePersistedSettings({}));
}

export class EncryptedStorageUnavailable extends Data.TaggedError("EncryptedStorageUnavailable") {
  override get message(): string {
    return "Encrypted credential storage is unavailable on this system.";
  }
}

const decodePersistedSettingsFile = Schema.decodeUnknownResult(
  Schema.fromJsonString(PersistedSettingsSchema),
);

function parsePersistedSettings(
  source: string,
  keepsOwnAccount: boolean,
): PersistedSettings | undefined {
  const decoded = decodePersistedSettingsFile(source);

  return Result.isSuccess(decoded)
    ? settledPersistedSettings(decoded.success, keepsOwnAccount)
    : undefined;
}

export class SettingsStore {
  readonly #directory: () => string;
  readonly #cipher: SecretCipher | undefined;
  readonly #vault: TokenVault | undefined;
  readonly #packaged: boolean;
  readonly #sessionAccountEmail: (() => Effect.Effect<string | undefined>) | undefined;
  readonly #fileSystem: FileSystem.FileSystem;
  readonly #path: Path.Path;
  readonly #writer: string | undefined;
  #held: PersistedSettings | undefined;
  #opened: { readonly cipherText: string; readonly tokens: AccountTokens } | undefined;
  #replaced = Deferred.makeUnsafe<undefined>();
  readonly #reads = Semaphore.makeUnsafe(1);
  #carried: WireRecord = {};
  readonly #writes = Semaphore.makeUnsafe(1);
  readonly #accounts = Semaphore.makeUnsafe(1);
  #strayCleared = false;
  #unwritten: StoredAccount | undefined;
  #accountRead: string | undefined;

  get<Field extends AppSettingField>(
    field: Field,
  ): Effect.Effect<AppSettingValue<Field>, PlatformError> {
    // SAFETY: PersistedSettings extends the schema-derived stored shape; the
    // generic field selects the same schema member on both sides.
    return Effect.map(this.#load(), (persisted) => persisted[field] as AppSettingValue<Field>);
  }

  set<Field extends AppSettingField>(
    field: Field,
    value: AppSettingValue<Field>,
  ): Effect.Effect<SettingsUpdateResult, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      yield* this.#mutate((persisted) => {
        if (persisted[field] === value) return undefined;
        const next: PersistedSettings = { ...persisted };

        if (value === undefined) delete next[field];
        else Object.assign(next, { [field]: value });

        return next;
      });

      return { status: ACTION_RESULT_STATUS.ACCEPTED, settings: yield* this.snapshot() };
    });
  }

  accountPreferences(): Effect.Effect<AccountPreferences, PlatformError> {
    return Effect.map(this.#load(), accountPreferencesFromPersisted);
  }

  applyAccountPreferences(
    settings: AccountPreferences,
    expected?: { accountEmail: string; preferences: AccountPreferences },
  ): Effect.Effect<
    SettingsUpdateResult & { changed: readonly AccountPreferenceField[] },
    PlatformError
  > {
    return Effect.gen({ self: this }, function* () {
      const changed: AccountPreferenceField[] = [];
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        if (expected && signedIn(persisted) !== expected.accountEmail) return undefined;

        const nextSettings = expected
          ? accountPreferencesWithLocalChanges(
              settings,
              accountPreferencesFromPersisted(persisted),
              expected.preferences,
            )
          : settings;

        const next: PersistedSettings = { ...persisted };

        for (const field of ACCOUNT_PREFERENCE_FIELDS) {
          // SAFETY: AccountPreferences is the parsed subset of JSON-compatible stored app settings.
          const value = nextSettings[field] as UnparsedWireValue;

          // SAFETY: AccountPreferenceField selects the same persisted JSON-compatible setting value.
          if (!sameAccountPreferenceValue(persisted[field] as UnparsedWireValue, value)) {
            changed.push(field);
          }

          Object.assign(next, { [field]: value });
        }

        return changed.length > 0 ? next : undefined;
      });

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        settings: yield* this.snapshot(),
        changed,
      };
    });
  }

  accountPreferencesSyncBaseline(
    accountEmail: string,
  ): Effect.Effect<AccountPreferences | undefined, PlatformError> {
    return Effect.map(this.#load(), (persisted) => {
      const sync = persisted.accountPreferencesSync;

      return sync?.accountEmail === accountEmail
        ? baselineOver(sync, accountPreferencesFromPersisted(persisted))
        : undefined;
    });
  }

  setAccountPreferencesSyncBaseline(
    accountEmail: string,
    preferences: AccountPreferences,
  ): Effect.Effect<boolean, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      let saved = false;
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        if (signedIn(persisted) !== accountEmail) return undefined;
        saved = true;

        const fields = ACCOUNT_PREFERENCE_FIELDS;
        const kept = persisted.accountPreferencesSync;

        if (
          kept?.accountEmail === accountEmail &&
          JSON.stringify(kept.preferences) === JSON.stringify(preferences) &&
          JSON.stringify(kept.fields) === JSON.stringify(fields)
        ) {
          return undefined;
        }

        return { ...persisted, accountPreferencesSync: { accountEmail, preferences, fields } };
      });

      return saved;
    });
  }

  shownWorkspace(): Effect.Effect<string | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const persisted = yield* this.#load();
      const accountEmail = (yield* this.#accountEmailOf())(persisted);
      const held = persisted.workspacePreferences;

      return accountEmail !== undefined && held?.accountEmail === accountEmail
        ? held.shown
        : undefined;
    });
  }

  showWorkspace(
    accountEmail: string,
    workspaceId: string,
  ): Effect.Effect<
    SettingsUpdateResult & { moved: boolean; changed: readonly AccountPreferenceField[] },
    PlatformError
  > {
    return Effect.gen({ self: this }, function* () {
      let moved = false;
      const changed: AccountPreferenceField[] = [];
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        if (signedIn(persisted) !== accountEmail) return undefined;
        const kept = persisted.workspacePreferences;
        const held = kept?.accountEmail === accountEmail ? kept : undefined;

        if (held?.shown === workspaceId) return undefined;
        moved = true;
        const local = accountPreferencesFromPersisted(persisted);
        const byWorkspace = { ...held?.byWorkspace };

        if (held !== undefined) byWorkspace[held.shown] = workspacePreferencesOf(local);

        const next: PersistedSettings = {
          ...persisted,
          workspacePreferences: { accountEmail, shown: workspaceId, byWorkspace },
        };

        if (held === undefined) return next;
        const scoped = byWorkspace[workspaceId] ?? {};

        for (const field of WORKSPACE_PREFERENCE_FIELDS) {
          // SAFETY: AccountPreferenceField selects the same persisted JSON-compatible setting value.
          const before = persisted[field] as UnparsedWireValue;
          // SAFETY: AccountPreferences is the parsed subset of JSON-compatible stored app settings.
          const after = scoped[field] as UnparsedWireValue;

          if (sameAccountPreferenceValue(before, after)) continue;
          changed.push(field);

          if (after === undefined) delete next[field];
          else Object.assign(next, { [field]: after });
        }

        const sync = persisted.accountPreferencesSync;

        if (sync?.accountEmail === accountEmail) {
          next.accountPreferencesSync = {
            ...sync,
            preferences: withWorkspacePreferences(sync.preferences, scoped),
          };
        }

        return next;
      });

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        settings: yield* this.snapshot(),
        moved,
        changed,
      };
    });
  }

  cacheExperiments(
    accountEmail: string,
    choices: ExperimentChoices,
  ): Effect.Effect<boolean, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      let changed = false;
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        if (signedIn(persisted) !== accountEmail) return undefined;

        if (JSON.stringify(experimentsOf(persisted, accountEmail)) === JSON.stringify(choices)) {
          return undefined;
        }

        changed = true;

        return { ...persisted, experiments: { accountEmail, choices } };
      });

      return changed;
    });
  }

  keptModels(key: KeptModelsKey): Effect.Effect<ModelsAnswer | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const persisted = yield* this.#load();
      const accountEmail = (yield* this.#accountEmailOf())(persisted);
      const { models } = persisted;

      return accountEmail !== undefined &&
        models?.accountEmail === accountEmail &&
        models.userId === key.userId &&
        models.workspaceId === key.workspaceId
        ? models.answer
        : undefined;
    });
  }

  keepModels(key: KeptModelsKey, answer: ModelsAnswer): Effect.Effect<void, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        const accountEmail = signedIn(persisted);

        if (accountEmail === undefined) return undefined;
        const { models } = persisted;

        if (
          models?.accountEmail === accountEmail &&
          models.userId === key.userId &&
          models.workspaceId === key.workspaceId &&
          JSON.stringify(models.answer) === JSON.stringify(answer)
        ) {
          return undefined;
        }

        return {
          ...persisted,
          models: { accountEmail, userId: key.userId, workspaceId: key.workspaceId, answer },
        };
      });
    });
  }

  forgetAccountRead(): void {
    this.#accountRead = undefined;
  }

  markAccountRead(accountEmail: string): Effect.Effect<boolean> {
    return Effect.sync(() => {
      if (this.#accountRead === accountEmail) return false;
      this.#accountRead = accountEmail;

      return true;
    });
  }

  lastProductEventDay(
    name: string,
    discriminator: string,
    account: string,
  ): Effect.Effect<string | undefined, PlatformError> {
    return Effect.map(
      this.#load(),
      (persisted) =>
        productEventDayEntries(persisted.productEventDays).find(
          (entry) =>
            entry.name === name &&
            entry.discriminator === discriminator &&
            entry.account === account,
        )?.day,
    );
  }

  keepProductEventDay(kept: KeptProductEventDay): Effect.Effect<void, PlatformError> {
    return this.#mutate((persisted) => {
      const entries = productEventDayEntries(persisted.productEventDays);

      const held = entries.find(
        (entry) =>
          entry.name === kept.name &&
          entry.discriminator === kept.discriminator &&
          entry.account === kept.account,
      );

      if (held?.day === kept.day) return undefined;
      const others = entries.filter((entry) => entry !== held && entry.day >= kept.day);

      return { ...persisted, productEventDays: productEventDaysFrom([...others, kept]) };
    });
  }

  #secretStorageAvailable: boolean | undefined;

  constructor(options: SettingsStoreOptions) {
    this.#directory = options.directory;
    this.#cipher = options.cipher;
    this.#vault = options.tokenVault === undefined ? undefined : heldTokenVault(options.tokenVault);
    this.#packaged = options.packaged ?? true;
    this.#sessionAccountEmail = options.sessionAccountEmail;
    this.#fileSystem = options.fileSystem;
    this.#path = options.path;
    this.#writer = options.writer;
  }

  snapshot(): Effect.Effect<AppSettings, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const persisted = yield* this.#load();
      const accountEmail = (yield* this.#accountEmailOf())(persisted);

      return {
        stored: {
          ...storedSettingsFromPersisted(persisted),
          usageData:
            persisted.usageData ??
            (this.#packaged
              ? APP_SETTING_SCHEMA.usageData.default
              : APP_SETTING_SCHEMA.usageData.unpackagedDefault),
        },
        experiments: experimentsOf(persisted, accountEmail),
        accountRead: accountEmail !== undefined && this.#accountRead === accountEmail,
      };
    });
  }

  readAccount(): Effect.Effect<StoredAccount | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      if (this.#unwritten !== undefined) {
        const held = yield* this.#keepRenewed();

        if (held !== undefined) return held;
      }

      const { account } = yield* this.#load();

      if (!account) {
        yield* this.#clearStrayTokens();

        return undefined;
      }

      const tokens = yield* this.#tokensOf(account);

      const keptSinceOpening = (yield* this.#load()).account;

      if (keptSinceOpening?.tokenCipher !== account.tokenCipher) return yield* this.readAccount();

      return tokens === undefined ? undefined : openedAccount(account, tokens);
    });
  }

  accountToRevoke(): Effect.Effect<Effect.Effect<StoredAccount | undefined>, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const { account } = yield* this.#load();

      if (account === undefined || this.#vault !== undefined || this.#unwritten !== undefined)
        return Effect.succeed(yield* this.readAccount());

      return Effect.map(this.#decryptTokens(account.tokenCipher), (tokens) =>
        tokens === undefined ? undefined : openedAccount(account, tokens),
      );
    });
  }

  #tokensOf(account: PersistedAccount): Effect.Effect<AccountTokens | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const vault = this.#vault;

      if (account.tokenCipher === TOKENS_IN_VAULT) {
        const text = vault === undefined ? undefined : yield* vault.read;

        return text === undefined ? undefined : vaultTokensFor(text, account.email);
      }

      const tokens =
        this.#held?.account?.tokenCipher === account.tokenCipher
          ? yield* Effect.raceFirst(
              this.#decryptTokens(account.tokenCipher),
              Deferred.await(this.#replaced),
            )
          : undefined;

      if (tokens !== undefined && vault !== undefined)
        yield* this.#moveIntoVault(vault, account, tokens);

      return tokens;
    });
  }

  #clearStrayTokens(): Effect.Effect<void, PlatformError> {
    const vault = this.#vault;

    if (vault === undefined || this.#strayCleared) return Effect.void;

    return this.#accounts.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        if ((yield* this.#load()).account !== undefined) return;
        yield* vault.clear;
        this.#strayCleared = true;
      }),
    );
  }

  #moveIntoVault(
    vault: TokenVault,
    account: PersistedAccount,
    tokens: AccountTokens,
  ): Effect.Effect<void> {
    const stillHeld = (persisted: PersistedSettings) =>
      persisted.account?.tokenCipher === account.tokenCipher;

    return this.#accounts.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        if (!stillHeld(yield* this.#load())) return;
        const moved = yield* Effect.result(vault.write(vaultText(tokens, account.email)));

        if (Result.isFailure(moved)) return;

        yield* this.#mutate((persisted) =>
          stillHeld(persisted) && persisted.account !== undefined
            ? { ...persisted, account: { ...persisted.account, tokenCipher: TOKENS_IN_VAULT } }
            : undefined,
        );
      }).pipe(Effect.ignore),
    );
  }

  accountSnapshot(): Effect.Effect<AccountSnapshot, PlatformError> {
    const named: Effect.Effect<Omit<PersistedAccount, "tokenCipher"> | undefined, PlatformError> =
      this.#vault === undefined
        ? Effect.map(this.#load(), (persisted) => this.#unwritten ?? persisted.account)
        : this.readAccount();

    return named.pipe(
      Effect.map((account) =>
        account
          ? {
              status: ACCOUNT_STATUS.SIGNED_IN,
              ...(account.id ? { id: account.id } : undefined),
              email: account.email,
              ...(account.name ? { name: account.name } : undefined),
              ...(account.pictureUrl ? { pictureUrl: account.pictureUrl } : undefined),
              provider: account.provider,
            }
          : { status: ACCOUNT_STATUS.SIGNED_OUT },
      ),
    );
  }

  setAccount(
    account: StoredAccount,
    write?: AccountWrite,
  ): Effect.Effect<AccountSnapshot, PlatformError | EncryptedStorageUnavailable> {
    return Effect.gen({ self: this }, function* () {
      const vault = this.#vault;

      const held = accountTokens(account);

      if (vault === undefined && !(yield* this.#secretStorageUsable())) {
        return yield* new EncryptedStorageUnavailable();
      }

      yield* this.#accounts.withPermits(1)(this.#keepAccount(account, held, write));

      return yield* this.accountSnapshot();
    });
  }

  #keepAccount(
    account: StoredAccount,
    held: AccountTokens,
    write: AccountWrite | undefined,
  ): Effect.Effect<void, PlatformError | EncryptedStorageUnavailable> {
    return Effect.gen({ self: this }, function* () {
      const committed = yield* Effect.result(this.#writeAccount(account, held));

      if (Result.isSuccess(committed)) {
        this.#unwritten = undefined;

        return;
      }

      if (write?.renewal !== true || (yield* this.#load()).account?.email !== account.email) {
        return yield* Effect.fail(committed.failure);
      }

      this.#unwritten = account;
    });
  }

  #keepRenewed(): Effect.Effect<StoredAccount | undefined> {
    return this.#accounts.withPermits(1)(
      Effect.suspend(() => {
        const account = this.#unwritten;

        if (account === undefined) return Effect.succeed(undefined);
        const held = accountTokens(account);

        return Effect.as(
          Effect.ignore(
            Effect.tap(this.#writeAccount(account, held), () =>
              Effect.sync(() => {
                if (this.#unwritten === account) this.#unwritten = undefined;
              }),
            ),
          ),
          account,
        );
      }),
    );
  }

  #writeAccount(
    account: StoredAccount,
    held: AccountTokens,
  ): Effect.Effect<void, PlatformError | EncryptedStorageUnavailable> {
    const cipher = this.#cipher;
    const vault = this.#vault;

    const sealed =
      vault !== undefined || cipher === undefined
        ? Effect.succeed(TOKENS_IN_VAULT)
        : Effect.map(cipher.encrypt(JSON.stringify(held)), Base64.encode);

    const kept = (tokenCipher: string) =>
      this.#mutate((persisted) => {
        const next: PersistedSettings = {
          ...persisted,
          account: {
            tokenCipher,
            ...(account.id ? { id: account.id } : undefined),
            email: account.email,
            ...(account.name ? { name: account.name } : undefined),
            ...(account.pictureUrl ? { pictureUrl: account.pictureUrl } : undefined),
            provider: account.provider,
          },
        };

        if (persisted.account?.email && persisted.account.email !== account.email) {
          for (const field of ACCOUNT_PREFERENCE_FIELDS) next[field] = undefined;
          delete next.accountPreferencesSync;
          delete next.experiments;
          delete next.models;
        }

        return next;
      });

    const heldOpen = (cipherText: string) =>
      Effect.sync(() => {
        if (this.#held?.account?.tokenCipher === cipherText)
          this.#opened = { cipherText, tokens: held };
      });

    return vault === undefined
      ? Effect.flatMap(sealed, (cipherText) =>
          Effect.andThen(kept(cipherText), heldOpen(cipherText)),
        )
      : Effect.andThen(vault.write(vaultText(held, account.email)), Effect.flatMap(sealed, kept));
  }

  clearAccount(): Effect.Effect<AccountSnapshot, PlatformError> {
    const keepsOwnAccount = this.#keepsOwnAccount();

    return Effect.as(
      this.#accounts.withPermits(1)(
        Effect.andThen(
          Effect.andThen(
            Effect.sync(() => {
              this.#unwritten = undefined;
            }),
            this.#vault?.clear ?? Effect.void,
          ),
          this.#mutate((persisted) => {
            this.forgetAccountRead();

            if (keepsOwnAccount && !persisted.account) return undefined;
            const { account: _account, ...withoutAccount } = persisted;
            const next: PersistedSettings = { ...withoutAccount };

            for (const field of ACCOUNT_PREFERENCE_FIELDS) next[field] = undefined;
            delete next.accountPreferencesSync;
            delete next.experiments;
            delete next.models;

            return next;
          }),
        ),
      ),
      { status: ACCOUNT_STATUS.SIGNED_OUT },
    );
  }

  #keepsOwnAccount(): boolean {
    return this.#cipher !== undefined || this.#vault !== undefined;
  }

  settleSessionAccount(accountEmail: string): Effect.Effect<void, PlatformError> {
    if (this.#keepsOwnAccount()) return Effect.void;

    return this.#mutate((persisted) => {
      const keptFor =
        persisted.accountPreferencesSync?.accountEmail ??
        persisted.experiments?.accountEmail ??
        persisted.models?.accountEmail;

      if (keptFor === undefined || keptFor === accountEmail) return undefined;
      const next: PersistedSettings = { ...persisted };

      for (const field of ACCOUNT_PREFERENCE_FIELDS) next[field] = undefined;
      delete next.accountPreferencesSync;
      delete next.experiments;
      delete next.models;

      return next;
    });
  }

  retireStoredApiKeys(): Effect.Effect<void, PlatformError> {
    return this.#mutate((persisted) => {
      if (!(STORED_API_KEYS_FIELD in this.#carried)) return undefined;
      const { [STORED_API_KEYS_FIELD]: _retired, ...carried } = this.#carried;
      this.#carried = carried;

      return { ...persisted };
    });
  }

  #accountEmailOf(): Effect.Effect<AccountEmailOf> {
    const read = this.#sessionAccountEmail;

    if (this.#keepsOwnAccount() || read === undefined) return Effect.succeed(STORED_ACCOUNT_EMAIL);

    return Effect.map(read(), (email) => () => email);
  }

  #mutate(
    mutate: (persisted: PersistedSettings) => PersistedSettings | undefined,
  ): Effect.Effect<void, PlatformError> {
    return this.#writes.withPermits(1)(
      Effect.gen({ self: this }, function* () {
        const persisted = yield* this.#rereadForWrite();
        const mutated = mutate(persisted);

        if (!mutated) return;
        const next: PersistedSettings = { ...mutated, version: SETTINGS_FILE_VERSION };
        yield* this.#write(next);
        this.#hold(next);
      }),
    );
  }

  #secretStorageUsable(): Effect.Effect<boolean> {
    return Effect.suspend(() => {
      if (this.#secretStorageAvailable !== undefined) {
        return Effect.succeed(this.#secretStorageAvailable);
      }

      return Effect.tap(this.#cipher?.isAvailable ?? Effect.succeed(false), (available) =>
        Effect.sync(() => {
          this.#secretStorageAvailable = available;
        }),
      );
    });
  }

  #hold(persisted: PersistedSettings): void {
    const before = this.#held?.account?.tokenCipher;
    this.#held = persisted;

    if (persisted.account?.tokenCipher !== this.#opened?.cipherText) this.#opened = undefined;

    if (persisted.account?.tokenCipher !== before) {
      Deferred.doneUnsafe(this.#replaced, Exit.succeed(undefined));
      this.#replaced = Deferred.makeUnsafe<undefined>();
    }
  }

  #decryptTokens(cipherText: string): Effect.Effect<AccountTokens | undefined> {
    if (this.#opened?.cipherText === cipherText) return Effect.succeed(this.#opened.tokens);
    const cipher = this.#cipher;
    const sealed = Base64.decode(cipherText);

    if (cipher === undefined || Result.isFailure(sealed)) return Effect.succeed(undefined);

    return Effect.match(cipher.decrypt(sealed.success), {
      onFailure: () => undefined,
      onSuccess: (plain) => {
        const tokens = Result.getOrUndefined(decodeAccountTokens(plain));

        if (tokens !== undefined && this.#held?.account?.tokenCipher === cipherText) {
          this.#opened = { cipherText, tokens };
        }

        return tokens;
      },
    });
  }

  #load(): Effect.Effect<PersistedSettings, PlatformError> {
    return this.#reads.withPermits(1)(
      Effect.suspend(() =>
        this.#held
          ? Effect.succeed(this.#held)
          : Effect.tap(this.#readPersisted(), (persisted) =>
              Effect.sync(() => {
                this.#hold(persisted);
              }),
            ),
      ),
    );
  }

  reload(): Effect.Effect<void, PlatformError> {
    return Effect.asVoid(this.#reread());
  }

  #rereadForWrite(): Effect.Effect<PersistedSettings, PlatformError> {
    if (this.#writer !== undefined) return this.#reread();

    return Effect.catch(this.#reread(), (error) => {
      const held = this.#held;

      return held === undefined ? Effect.fail(error) : Effect.succeed(held);
    });
  }

  #reread(): Effect.Effect<PersistedSettings, PlatformError> {
    return this.#reads.withPermits(1)(
      Effect.tap(this.#readPersisted(), (persisted) =>
        Effect.sync(() => {
          this.#hold(persisted);
        }),
      ),
    );
  }

  #readPersisted(): Effect.Effect<PersistedSettings, PlatformError> {
    return Effect.map(this.#onFileSystem(readSettingsFileText(this.#directory())), (source) => {
      this.#carried = {};

      if (source === undefined) return defaultPersistedSettings();
      const parsed = parsePersistedSettings(source, this.#keepsOwnAccount());

      if (parsed === undefined) return defaultPersistedSettings();
      this.#carried = carriedSettingsFields(source);

      return parsed;
    });
  }

  #write(persisted: PersistedSettings): Effect.Effect<void, PlatformError> {
    const written = { ...encodePersistedSettings(persisted), ...this.#carried };

    return this.#onFileSystem(
      writeSettingsFileAtomic(
        this.#directory(),
        `${JSON.stringify(written, undefined, 2)}\n`,
        this.#writer,
      ),
    );
  }

  #onFileSystem<A>(
    effect: Effect.Effect<A, PlatformError, FileSystem.FileSystem | Path.Path>,
  ): Effect.Effect<A, PlatformError> {
    return effect.pipe(
      Effect.provideService(FileSystem.FileSystem, this.#fileSystem),
      Effect.provideService(Path.Path, this.#path),
    );
  }
}
