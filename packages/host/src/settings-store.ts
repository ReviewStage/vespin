import {
  ACCOUNT_STATUS,
  type AccountProvider,
  type AccountSnapshot,
  isAccountProvider,
} from "@repo/credentials/snapshot";
import { type ModelsAnswer, modelsAnswerSchema } from "@repo/features/models-wire";
import type { AppSettings, SettingsResetScope, SettingsUpdateResult } from "@repo/settings/wire";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireNumber,
  isWireString,
  wireRecord as readWireRecord,
  type UnparsedWireValue,
  type WireRecord,
  type WireValue,
} from "@repo/wire";
import { declareReader } from "@repo/wire/effect";
import { Data, Effect, Exit, Option, Result, Schema, Semaphore, type Types } from "effect";
import { Base64 } from "effect/encoding";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";
import { readSettingsFileText, writeSettingsFileAtomic } from "./effect/settings-store-io.js";

export type { StoredAccount } from "@repo/credentials";

import type { AccountWrite, StoredAccount } from "@repo/credentials";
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
} from "@repo/settings";

const SETTINGS_FILE_VERSION = 2;

const SETTINGS_FIELD = {
  ACCOUNT: "account",
  ACCOUNT_PREFERENCES_SYNC: "accountPreferencesSync",
  EXPERIMENTS: "experiments",
  MODELS: "models",
  PRODUCT_EVENT_DAYS: "productEventDays",
  USAGE_INSTALL_ID: "usageInstallId",
  VERSION: "version",
} as const;

/** Where an earlier build kept its provider keys, ciphertext by provider id. */
const STORED_API_KEYS_FIELD = "apiKeys";

/**
 * A credential is only ever written through OS-provided encryption. Electron's
 * `safeStorage` satisfies this on macOS by deriving its key from the Keychain.
 *
 * Every member of this interface reaches the Keychain, `isAvailable` included:
 * it answers by fetching the same key the other two use. So none of them may be
 * called to fill in a display value — only to protect or recover a credential
 * the user has.
 */
export interface SecretCipher {
  isAvailable(): boolean;
  encrypt(plainText: string): Uint8Array;
  decrypt(cipherText: Uint8Array): string;
  /**
   * `plainText` sealed and answered as the base64 of what `encrypt` would
   * answer, in one step, where the platform does both faster than
   * JavaScript, as the Mac's `safeStorage` does. Where it is present, a
   * caller keeping sealed text prefers it to `encrypt` and its own base64.
   */
  sealText?(plainText: string): string;
  /** `sealText`'s reverse: the text the base64 of a sealing holds, whether `sealText` or `encrypt` sealed it. */
  openText?(sealedText: string): string;
}

/**
 * The account's tokens kept by the platform itself, as the iPhone's Keychain
 * keeps them through `expo-secure-store`, rather than sealed by the host
 * into the settings file. The settings file then keeps only who is signed in,
 * with `TOKENS_IN_VAULT` in its tokens' place.
 */
export interface TokenVault {
  /** The tokens' text the platform keeps, or none where it keeps none or won't read. */
  readonly read: Effect.Effect<string | undefined>;
  /** Keeps `tokens`' text in place of any kept before; fails where the platform refuses it. */
  readonly write: (tokens: string) => Effect.Effect<void, EncryptedStorageUnavailable>;
  /** Forgets the tokens' text, as a sign-out does. */
  readonly clear: Effect.Effect<void>;
}

/** What the settings file keeps in an account's tokens' place where a `TokenVault` keeps them. */
export const TOKENS_IN_VAULT = "token-vault";

export interface SettingsStoreOptions {
  directory: () => string;
  /**
   * What the account's tokens are sealed with. Without one the store holds no
   * account: none is read back, and keeping one is refused as it is where the
   * cipher is unavailable.
   */
  cipher: SecretCipher | undefined;
  /**
   * Where the platform keeps the account's tokens itself. Where it's handed,
   * the store keeps an account with no cipher, and a record whose tokens an
   * older build sealed is opened once with `cipher` and moved into it, so an
   * update signs no one out.
   */
  tokenVault?: TokenVault;
  /**
   * Whether this run is a packaged build, which decides what a setting whose
   * default is the build's reads as while nothing is stored. True by default.
   */
  packaged?: boolean;
  /**
   * Who is signed in, for a store handed no cipher, which keeps no account of
   * its own (a browser's cookie session): the address the account's
   * experiments and synced preferences are kept under. A store that keeps
   * the account reads it off its own record and never asks this.
   */
  sessionAccountEmail?: () => Effect.Effect<string | undefined>;
  /**
   * The file system `#readPersisted` and `#write` below reach the settings
   * file through, resolved once by the composer from the host's own assembly
   * rather than by a layer this class stands up for itself. It is the service
   * and not a runtime, so every method here is an effect with nothing left in
   * its context for a caller to provide.
   */
  fileSystem: FileSystem.FileSystem;
  /** The path service the settings file's own path is joined through, resolved by the same composer. */
  path: Path.Path;
  /**
   * This store's own name among several writing one file (browser tabs over
   * one storage), which its writes' temporary file is named by. A store that
   * is its file's one writer, as the desktop's is, is handed none.
   */
  writer?: string;
}

/* ----- The settings file's record ----- */

/**
 * The settings file is read as a `Schema` whose every field is a total
 * reader: what a field cannot read is that field's fallback, never a refused
 * file, because a file this build half-understands still carries the
 * account an older or newer build wrote, and the next write must not lose it.
 * The one refusal is a file whose top level is not an object, which
 * `parsePersistedSettings` below reads as no file at all. No
 * model is ever shown this record, so the node a reader declares is a
 * placeholder and nothing draws it.
 */
const SETTINGS_FIELD_NODE = {
  type: "object",
  properties: {},
  required: [],
  additionalProperties: false,
} as const;

/** A field read by a total reader, over the raw value the file holds under its key. */
function settingsField<Value>(read: (value: UnparsedWireValue) => Value) {
  return declareReader<Value>((value) => ({ ok: true, value: read(value) }), SETTINGS_FIELD_NODE);
}

/** A key the file does not hold is read as if it held nothing, so the reader answers its fallback. */
const ABSENT = Effect.succeed(undefined);

/** Account tokens encrypted together; only display identity stays plaintext. */
interface PersistedAccount {
  tokenCipher: string;
  /** Absent where the sign-in's identity carried none; see `AccountIdentity`. */
  id?: string;
  email: string;
  name?: string;
  pictureUrl?: string;
  provider: AccountProvider;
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

/**
 * The stored settings, each read through its own guard, so an entry the
 * build's own table does not list is dropped: a file written by another
 * build may pair an agent with a model this one does not know, and honoring
 * it would send a value no documented endpoint takes. A guard answers a value
 * on both branches, the default where it refuses, so every field decodes.
 */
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

/** A field's value as the merge settles it: the remote one where this device left it as last synced, its own otherwise. */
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

/**
 * Last account-preference baseline used for hosted sync. It is local
 * bookkeeping only: when the hosted write fails and the app restarts, this
 * is what lets the next hosted read keep local edits made since the last
 * successful baseline instead of treating the current local file as already
 * synced.
 */
interface PersistedAccountPreferencesSync {
  accountEmail: string;
  preferences: AccountPreferences;
  /**
   * The account preferences the build that kept the baseline synced, so a
   * preference a later build carries to the account is told from one this
   * device let go of; absent from a baseline kept before baselines named
   * theirs (`FIELDS_BEFORE_COVERAGE`).
   */
  fields?: readonly AccountPreferenceField[];
}

/** What a baseline that names no fields covers: every account preference but the diff display's, which the account carried only after. */
const FIELDS_BEFORE_COVERAGE: readonly AccountPreferenceField[] = ACCOUNT_PREFERENCE_FIELDS.filter(
  (field) => !DIFF_DISPLAY_FIELDS.some((diff) => diff === field),
);

/** The account preferences a stored baseline names as covered, each one this build knows. */
function coveredFields(value: UnparsedWireValue): readonly AccountPreferenceField[] {
  if (!Array.isArray(value)) return FIELDS_BEFORE_COVERAGE;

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

/**
 * A stored baseline as the merge reads it: what this device last synced of
 * each preference the baseline covers, and this device's own value of each
 * it does not, since this device never synced that one at all. Note that a
 * preference this build carries to the account for the first time so reads
 * as unchanged here, because a choice made before the account carried it is
 * no edit since a sync: the account's choice, where another device already
 * wrote one, is taken over it, and where none stands this device's own is
 * written up as the first.
 */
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

/**
 * The account's experiments as the service last answered them, and whose
 * they are. Local bookkeeping only, since the choice is the account's on the
 * service: it is what lets a launch draw the gated surfaces as they stood
 * before the service has answered, and it is kept only for the account
 * signed in, so a sign-out or another account's sign-in leaves none behind.
 */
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

/**
 * The models the service last answered the account signed in
 * (`GET /api/models`), and whose they are, by the address the record names
 * and the id the read is keyed by. Local bookkeeping only, as the
 * experiments are: it is what lets a launch draw the model and Runs on
 * pickers as they last stood while the service is asked again, and it is
 * kept only for the account signed in, so a sign-out or another account's
 * sign-in leaves none behind. It holds the answer alone, which names no
 * credential: the models offered and the account's devices.
 */
interface PersistedModels {
  accountEmail: string;
  userId: string;
  answer: ModelsAnswer;
}

const decodeModelsAnswer = Schema.decodeUnknownOption(modelsAnswerSchema);

function storedModels(value: UnparsedWireValue): PersistedModels | undefined {
  const held = readWireRecord(value);

  if (!held || !isWireString(held.accountEmail) || !held.accountEmail) return undefined;

  if (!isWireString(held.userId) || !held.userId) return undefined;
  const answer = decodeModelsAnswer(held.answer);

  return Option.isNone(answer)
    ? undefined
    : { accountEmail: held.accountEmail, userId: held.userId, answer: answer.value };
}

/**
 * One once-a-day usage count as last sent: which event, for what, for which
 * account (the sender's opaque account key), and the UTC day.
 */
export interface KeptProductEventDay {
  readonly name: string;
  readonly discriminator: string;
  readonly account: string;
  readonly day: string;
}

/**
 * The UTC day each once-a-day usage count was last sent, by event, then
 * discriminator, then account: nested rather than an interpolated key, so the
 * three stay apart. Local bookkeeping only, so a relaunch the same day does
 * not count the day again; it is kept whoever signs in, since the point is
 * that another account's day is its own, and only the newest day stays.
 */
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

/** The nested record of these entries, built through `Map`s so no key from the file reaches a prototype. */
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

/**
 * The settings file's record: the version and the keys every file carries,
 * the sections a file holds only while something stands in them, and every
 * stored setting. Read by `parsePersistedSettings` and written by
 * `#write`; a key beside these is carried through every write as the file
 * held it (`carriedSettingsFields`). `settledPersistedSettings` below is the
 * rule between two fields no one field's reader can hold.
 */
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
  [SETTINGS_FIELD.USAGE_INSTALL_ID]: Schema.optionalKey(
    settingsField((value) => (isWireString(value) && value ? value : undefined)),
  ),
  ...storedSettingFields,
});

/** Mutable, because the store edits a copy section by section before it writes. */
export type PersistedSettings = Types.Mutable<typeof PersistedSettingsSchema.Type>;

const decodePersistedSettings = Schema.decodeUnknownSync(PersistedSettingsSchema);
const encodePersistedSettings = Schema.encodeSync(PersistedSettingsSchema);

/**
 * The two OAuth tokens one Keychain-backed ciphertext holds, as `setAccount`
 * sealed them, and the Mac's own session beside them once it holds one; a
 * ciphertext sealed before the Mac held sessions reads as one without.
 */
const AccountTokensSchema = Schema.Struct({
  accessToken: Schema.String,
  refreshToken: Schema.String,
  sessionToken: Schema.optionalKey(Schema.String),
});

type AccountTokens = typeof AccountTokensSchema.Type;

const decodeAccountTokens = Schema.decodeUnknownResult(Schema.fromJsonString(AccountTokensSchema));

/**
 * The tokens' text a `TokenVault` keeps: the tokens and whose they are, so a
 * record naming another account (a sign-in whose record write failed after
 * its vault write) reads as no account rather than as one person's identity
 * over another's tokens.
 */
const VaultTokensSchema = Schema.Struct({
  ...AccountTokensSchema.fields,
  accountEmail: Schema.String,
});

const decodeVaultTokens = Schema.decodeUnknownResult(Schema.fromJsonString(VaultTokensSchema));

/** `tokens` as the vault keeps them, for `accountEmail`. */
function vaultText(tokens: AccountTokens, accountEmail: string): string {
  return JSON.stringify({ ...tokens, accountEmail });
}

/** The tokens a vault's text holds for `accountEmail`, and none for anyone else. */
function vaultTokensFor(text: string, accountEmail: string): AccountTokens | undefined {
  const decoded = Result.getOrUndefined(decodeVaultTokens(text));

  if (decoded === undefined || decoded.accountEmail !== accountEmail) return undefined;
  const { accountEmail: _accountEmail, ...tokens } = decoded;

  return tokens;
}

/**
 * `vault` with the text it last read or kept held in memory, so the account's
 * every service call, two reads each and about twenty follows at once on a
 * phone's launch, reads the platform's store once rather than each time. Note
 * that only text is held: a read that found none, or failed, asks again next
 * time, and a write the vault refused or a clear forgets what was held, so
 * the next read asks the vault itself, as a clear's retry needs. A read that
 * a write or clear overtook reads again, so it never answers, or holds, the
 * text that change replaced.
 */
function heldTokenVault(vault: TokenVault): TokenVault {
  let held: string | undefined;
  // Each write or clear moves this on, so a read begun before it never holds the text it replaced, which for a rotated refresh token would revoke the account's sign-in.
  let generation = 0;

  // Note that misses read one at a time, so the follows a launch starts at once wait on the first read rather than each asking the vault.
  const misses = Semaphore.makeUnsafe(1);

  /** The vault's text, read again where a write or clear landed while it was read, since what it read is then what that change replaced. */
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

/**
 * The record as the store keeps it: a section its reader could not read is
 * not a key holding `undefined` but no key at all, and a sync baseline and
 * the experiments and the models are kept only for the account signed in,
 * since one left by another account would let that account's edits stand in
 * for this one's.
 * A store that keeps no account of its own (a browser's cookie session)
 * keeps both as they are, each naming the account it is for, and reads one
 * only for the account its session names.
 */
function settledPersistedSettings(
  persisted: PersistedSettings,
  keepsOwnAccount = true,
): PersistedSettings {
  const { account, accountPreferencesSync, experiments, models, ...settings } = persisted;

  const keptFor = (section: { readonly accountEmail: string } | undefined) =>
    section !== undefined && (!keepsOwnAccount || section.accountEmail === account?.email);

  return {
    ...settings,
    ...(account ? { account } : undefined),
    ...(keptFor(accountPreferencesSync) ? { accountPreferencesSync } : undefined),
    ...(keptFor(experiments) ? { experiments } : undefined),
    ...(keptFor(models) ? { models } : undefined),
  };
}

/** The signed-in account's experiments as last cached, and none for anyone else or for no one. */
function experimentsOf(
  persisted: PersistedSettings,
  accountEmail: string | undefined,
): ExperimentChoices {
  const { experiments } = persisted;

  return accountEmail !== undefined && experiments?.accountEmail === accountEmail
    ? experiments.choices
    : NO_EXPERIMENTS;
}

/** Who a settings record is kept for, read off the record itself or named apart from it. */
type AccountEmailOf = (persisted: PersistedSettings) => string | undefined;

const STORED_ACCOUNT_EMAIL: AccountEmailOf = (persisted) => persisted.account?.email;

const DECLARED_SETTINGS_FIELDS: ReadonlySet<string> = new Set(
  Object.keys(PersistedSettingsSchema.fields),
);

/**
 * Every top-level key of the file this build's record does not declare, as
 * the file holds it. Another build's keys, credentials, and choices are
 * written back unchanged and never decrypted, so a build that reads less
 * than an earlier one does not erase what the earlier one stored, and that
 * build finds it again once it is back.
 */
function carriedSettingsFields(source: string): WireRecord {
  const parsed = Result.try(() => JSON.parse(source));

  if (Result.isFailure(parsed) || !isRecord(parsed.success)) return {};

  return Object.fromEntries(
    Object.entries(parsed.success).filter(([field]) => !DECLARED_SETTINGS_FIELDS.has(field)),
  );
}

/** Every field at its fallback: the record an empty file decodes to. */
function defaultPersistedSettings(): PersistedSettings {
  return settledPersistedSettings(decodePersistedSettings({}));
}

/**
 * Keeping an account was refused because no cipher can seal its tokens: the
 * store was handed none, or the system's encrypted storage is unavailable.
 */
export class EncryptedStorageUnavailable extends Data.TaggedError("EncryptedStorageUnavailable") {
  override get message(): string {
    return "Encrypted credential storage is unavailable on this system.";
  }
}

const decodePersistedSettingsFile = Schema.decodeUnknownResult(
  Schema.fromJsonString(PersistedSettingsSchema),
);

/**
 * The settings file's shape, decoded once through `PersistedSettingsSchema`;
 * nothing for a file that is not JSON or whose top level is not an object,
 * which the caller reads as no file at all.
 */
function parsePersistedSettings(
  source: string,
  keepsOwnAccount: boolean,
): PersistedSettings | undefined {
  const decoded = decodePersistedSettingsFile(source);

  return Result.isSuccess(decoded)
    ? settledPersistedSettings(decoded.success, keepsOwnAccount)
    : undefined;
}

/**
 * Reads and writes the small set of user-owned settings the app needs. The
 * stored account's tokens stay in the main process: no accessor returns them
 * to a renderer.
 */
export class SettingsStore {
  readonly #directory: () => string;
  readonly #cipher: SecretCipher | undefined;
  readonly #vault: TokenVault | undefined;
  readonly #packaged: boolean;
  readonly #sessionAccountEmail: (() => Effect.Effect<string | undefined>) | undefined;
  readonly #fileSystem: FileSystem.FileSystem;
  readonly #path: Path.Path;
  readonly #writer: string | undefined;
  /**
   * The settings as last read or written. The gate beside it is what makes a
   * read shared rather than repeated: a second reader waits for the first
   * read to land and then finds it here, and a read that failed leaves
   * nothing behind, so the next reader tries the file again.
   */
  #held: PersistedSettings | undefined;
  readonly #reads = Semaphore.makeUnsafe(1);
  /** The file's undeclared keys as last read, written back beside every write. */
  #carried: WireRecord = {};
  /**
   * Runs one settings change at a time. Serializing only the file write is not
   * enough: two changes started together would both read the same file before
   * either wrote, so the later write would drop the other's change.
   */
  readonly #writes = Semaphore.makeUnsafe(1);
  /**
   * Runs one change of who is signed in at a time, across the vault and the
   * record: a sign-in, a sign-out, or an older build's tokens moving into the
   * vault. Without it a move begun for one account could write its tokens
   * after a sign-out cleared the vault, or over the next account's.
   */
  readonly #accounts = Semaphore.makeUnsafe(1);
  /** Whether this run has cleared the vault of tokens no record names; see `#clearStrayTokens`. */
  #strayCleared = false;
  /**
   * The account's renewed tokens where a renewal's write failed, kept for this
   * run and written again on each read until one lands. Note that the pair it
   * replaced is already rotated away on the service, which deletes every
   * token of the account's client when one is presented again.
   */
  #unwritten: StoredAccount | undefined;
  /**
   * The account whose preferences the service has answered, or failed to,
   * since it signed in to this host: until then the preferences this store
   * holds for it may be none of its own, as on a device it never used.
   */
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

  /**
   * Keeps the experiments the service answered for the account signed in,
   * answering whether they changed what the store held. An answer for an
   * account no longer signed in is dropped, since it is no choice of the
   * account that is.
   */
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

  /** The models last kept for `userId`, where that is who is signed in now; none for anyone else or for no one. */
  keptModels(userId: string): Effect.Effect<ModelsAnswer | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const persisted = yield* this.#load();
      const accountEmail = (yield* this.#accountEmailOf())(persisted);
      const { models } = persisted;

      return accountEmail !== undefined &&
        models?.accountEmail === accountEmail &&
        models.userId === userId
        ? models.answer
        : undefined;
    });
  }

  /**
   * Keeps the models the service answered `userId`, the account signed in,
   * in place of the ones kept before; nothing is written where they are the
   * ones kept, or where nobody is signed in.
   */
  keepModels(userId: string, answer: ModelsAnswer): Effect.Effect<void, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const signedIn = yield* this.#accountEmailOf();
      yield* this.#mutate((persisted) => {
        const accountEmail = signedIn(persisted);

        if (accountEmail === undefined) return undefined;
        const { models } = persisted;

        if (
          models?.accountEmail === accountEmail &&
          models.userId === userId &&
          JSON.stringify(models.answer) === JSON.stringify(answer)
        ) {
          return undefined;
        }

        return { ...persisted, models: { accountEmail, userId, answer } };
      });
    });
  }

  /** That no account's preferences stand read, as when its session leaves this host. */
  forgetAccountRead(): void {
    this.#accountRead = undefined;
  }

  /** That the service answered `accountEmail`'s preferences, or failed to; answers whether that is news. */
  markAccountRead(accountEmail: string): Effect.Effect<boolean> {
    return Effect.sync(() => {
      if (this.#accountRead === accountEmail) return false;
      this.#accountRead = accountEmail;

      return true;
    });
  }

  /** The UTC day one once-a-day usage count was last sent for this account, or nothing. */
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

  /**
   * Keeps the day one once-a-day usage count was last sent, as the clock
   * read it, back as well as forward, so a clock that was wrong never hides a
   * real day. Every entry from an earlier day is dropped, since no guard
   * reads it again.
   */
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

  /**
   * This install's random id, which usage counts are filed under in place of
   * the account: made with `createId` the first time it is asked for and kept
   * in the file from then on, through sign-outs and other accounts alike, so
   * it names the install and never a person.
   */
  usageInstallId(createId: () => string): Effect.Effect<string, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const held = (yield* this.#load()).usageInstallId;

      if (held !== undefined) return held;
      const made = createId();
      let kept = made;

      // Note that the write reads the file again, because another window may have kept one first.
      yield* this.#mutate((persisted) => {
        if (persisted.usageInstallId !== undefined) {
          kept = persisted.usageInstallId;

          return undefined;
        }

        return { ...persisted, usageInstallId: made };
      });

      return kept;
    });
  }

  /** Whether the cipher can protect a secret, asked at most once a run; unasked until then. */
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
          // Resolved by the build, so a run from source counts nothing until
          // its developer turns usage data on.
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

  /** Returns account credentials only to the main process. */
  readAccount(): Effect.Effect<StoredAccount | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      // Note that the held tokens are taken inside the gate, so a read answers the newest renewal's, and none a sign-out dropped while it waited.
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

      if (tokens === undefined) return undefined;

      return {
        ...tokens,
        ...(account.id ? { id: account.id } : undefined),
        email: account.email,
        ...(account.name ? { name: account.name } : undefined),
        ...(account.pictureUrl ? { pictureUrl: account.pictureUrl } : undefined),
        provider: account.provider,
      };
    });
  }

  /**
   * The account's tokens: the vault's where the record says the vault keeps
   * them, and otherwise the sealed text's, which, where a vault is handed, is
   * an older build's and is moved into the vault once read, its record then
   * naming the vault. Note that a move the vault refuses leaves the sealed
   * text as it was, so the next launch moves it again rather than signing out.
   */
  #tokensOf(account: PersistedAccount): Effect.Effect<AccountTokens | undefined, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      const vault = this.#vault;

      if (account.tokenCipher === TOKENS_IN_VAULT) {
        const text = vault === undefined ? undefined : yield* vault.read;

        return text === undefined ? undefined : vaultTokensFor(text, account.email);
      }

      const tokens = this.#decryptTokens(account.tokenCipher);

      if (tokens !== undefined && vault !== undefined)
        yield* this.#moveIntoVault(vault, account, tokens);

      return tokens;
    });
  }

  /**
   * Clears tokens the vault holds while no record names them, once a run: a
   * sign-out whose vault delete failed after the record went, or an app
   * deleted and installed again, since the iPhone's Keychain outlives the
   * app. It's checked again inside the account gate, so a sign-in whose
   * vault write is ahead of its record never loses its tokens.
   */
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

  /**
   * Moves an older build's sealed tokens into the vault, the record then
   * naming it. It runs only while the record still holds those sealed tokens,
   * checked inside the account gate, so a sign-out or another sign-in since
   * the read is never undone. Note that the move is best-effort: a vault that
   * refuses, or a record that won't write, leaves the sealed text as it was,
   * and the next read moves it again.
   */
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
    return Effect.map(this.readAccount(), (account) =>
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
    );
  }

  /** Stores both OAuth tokens, and the session when there is one, under one Keychain-backed ciphertext. */
  setAccount(
    account: StoredAccount,
    write?: AccountWrite,
  ): Effect.Effect<AccountSnapshot, PlatformError | EncryptedStorageUnavailable> {
    return Effect.gen({ self: this }, function* () {
      const cipher = this.#cipher;
      const vault = this.#vault;

      const held: AccountTokens = {
        accessToken: account.accessToken,
        refreshToken: account.refreshToken,
        ...(account.sessionToken ? { sessionToken: account.sessionToken } : undefined),
      };

      if (vault === undefined && (!cipher || !this.#secretStorageUsable())) {
        return yield* new EncryptedStorageUnavailable();
      }

      yield* this.#accounts.withPermits(1)(this.#keepAccount(account, held, write));

      return yield* this.accountSnapshot();
    });
  }

  /**
   * Writes `account`, run inside the account gate. A renewal's write that
   * fails, for the account the record still names, keeps the tokens for the
   * run (`#unwritten`) rather than lose the one pair the service still takes;
   * any other failed write, a sign-in again for the same account among them,
   * fails, so its caller's cleanup runs.
   */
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

  /** Writes the renewed tokens a failed write left held, letting them go once the write lands, and answers them; answers none where none are held, as after a sign-out. */
  #keepRenewed(): Effect.Effect<StoredAccount | undefined> {
    return this.#accounts.withPermits(1)(
      Effect.suspend(() => {
        const account = this.#unwritten;

        if (account === undefined) return Effect.succeed(undefined);
        const { accessToken, refreshToken, sessionToken } = account;

        const held: AccountTokens = {
          accessToken,
          refreshToken,
          ...(sessionToken ? { sessionToken } : undefined),
        };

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

  /**
   * Keeps `account` with its tokens `held`, which its callers run inside the account gate: the
   * vault keeps the tokens before the record names it, so a record never
   * names tokens nobody keeps, and a record a failed write left naming the
   * account before reads none of them (`vaultTokensFor`). Another account's
   * preferences, sync baseline, experiments and models go with it.
   */
  #writeAccount(
    account: StoredAccount,
    held: AccountTokens,
  ): Effect.Effect<void, PlatformError | EncryptedStorageUnavailable> {
    const cipher = this.#cipher;
    const vault = this.#vault;

    // Note that a cipher that throws fails the write here rather than escape it, as the desktop's `safeStorage` can.
    const sealed =
      vault !== undefined || cipher === undefined
        ? Effect.succeed(TOKENS_IN_VAULT)
        : Effect.try({
            try: () => Base64.encode(cipher.encrypt(JSON.stringify(held))),
            catch: () => new EncryptedStorageUnavailable(),
          });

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

    return vault === undefined
      ? Effect.flatMap(sealed, kept)
      : Effect.andThen(vault.write(vaultText(held, account.email)), Effect.flatMap(sealed, kept));
  }

  /**
   * The account's departure: its record and everything kept for it go. A
   * store that keeps no account of its own still drops what it kept for the
   * session's account, since that account is the one leaving.
   */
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
            // Note that the account's preferences go below, so a sign-in again reads them again before they stand.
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

  /** Whether this store keeps the account itself, its tokens sealed or in a vault, rather than reading it off a session it keeps none for. */
  #keepsOwnAccount(): boolean {
    return this.#cipher !== undefined || this.#vault !== undefined;
  }

  /**
   * For a store that keeps no account of its own: the account its session
   * names now. Where what the record keeps for an account (the sync baseline,
   * the experiments, the models) is someone else's, the account preferences beside it are
   * theirs too and go with it, as `setAccount` drops them for another
   * address, so one person's choices never stand in for the next one's.
   * Asked as the account arrives, before anything is written for it. A
   * store that keeps its own account settles this in `setAccount`.
   */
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

  /**
   * Drops every provider key an earlier build stored, since no build reads
   * one any more, so none stays on disk. A ciphertext is never decrypted to
   * be dropped.
   */
  retireStoredApiKeys(): Effect.Effect<void, PlatformError> {
    return this.#mutate((persisted) => {
      if (!(STORED_API_KEYS_FIELD in this.#carried)) return undefined;
      const { [STORED_API_KEYS_FIELD]: _retired, ...carried } = this.#carried;
      this.#carried = carried;

      return { ...persisted };
    });
  }

  /**
   * Returns one group of preferences to its defaults in a single write, by
   * forgetting the choices rather than storing copies of the defaults: an
   * optional field is deleted the way its own clear deletes it, and a plain
   * boolean goes back to the value `APP_SETTING_DEFAULTS` states — so a
   * default that moves in a later build moves these settings with it. The
   * scopes are fixed by this build and none reaches a credential, an account,
   * or the agent pairing, whose own row already offers the provider's default.
   * A scope already at its defaults writes nothing, like any other setter
   * asked for the value it holds. The fields `kept` are left as the file
   * holds them, inside the same write: the rows the asking page does not
   * draw, so a reset never returns a choice its reader could not see, and
   * never writes back an older reading over another window's newer one.
   */
  resetSettings(
    scope: SettingsResetScope,
    kept: readonly AppSettingField[] = [],
  ): Effect.Effect<SettingsUpdateResult, PlatformError> {
    return Effect.gen({ self: this }, function* () {
      yield* this.#mutate((persisted) => {
        const next: PersistedSettings = { ...persisted };

        for (const field of APP_SETTING_FIELDS) {
          const definition = APP_SETTING_SCHEMA[field];

          if (!("resetScope" in definition) || definition.resetScope !== scope) continue;

          if (kept.includes(field)) continue;

          if (definition.guard(undefined).valid) delete next[field];
          else Object.assign(next, { [field]: definition.default });
        }

        const changed = APP_SETTING_FIELDS.some((field) => next[field] !== persisted[field]);

        return changed ? next : undefined;
      });

      return { status: ACTION_RESULT_STATUS.ACCEPTED, settings: yield* this.snapshot() };
    });
  }

  /**
   * Who the account's experiments and synced preferences are kept for: the
   * account this store keeps, or, for a store that keeps none, the account
   * the session names, read once before the record it is compared with.
   */
  #accountEmailOf(): Effect.Effect<AccountEmailOf> {
    const read = this.#sessionAccountEmail;

    if (this.#keepsOwnAccount() || read === undefined) return Effect.succeed(STORED_ACCOUNT_EMAIL);

    return Effect.map(read(), (email) => () => email);
  }

  /**
   * The one settings write: serialize, read the file again, mutate, stamp,
   * write, and cache. The read is the file's and not the held copy, because
   * another writer on the same file (a second browser tab over one storage)
   * may have written since this store last read it, and a change applied to
   * the held copy would write that writer's fields back as they were. A
   * mutator answering nothing means the stored value is already the one
   * asked for, so nothing is written. It runs exactly once per call, so it
   * may record what it decided for its caller to read afterwards. A store
   * that is its file's one writer (no `writer`, as the desktop's) writes over
   * the copy it holds where that read fails, since nobody else can have
   * written the file since it was held; one of several writers fails the
   * write rather than write another's fields back as they were.
   */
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
        this.#held = next;
      }),
    );
  }

  /**
   * Asks the cipher whether it can protect a key, and remembers the answer. The
   * question is asked at most once per run, and only from a path that has a
   * credential in hand: on macOS asking is a Keychain read, which is the
   * permission dialog this deliberately keeps out of an ordinary launch.
   */
  #secretStorageUsable(): boolean {
    if (this.#secretStorageAvailable === undefined) {
      let available = false;

      try {
        available = this.#cipher?.isAvailable() ?? false;
      } catch {
        available = false;
      }

      this.#secretStorageAvailable = available;
    }

    return this.#secretStorageAvailable;
  }

  /**
   * One stored ciphertext's token pair, or nothing. Unrecoverable is an
   * answer: a value encrypted under a different OS account, or against a
   * rotated Keychain entry, cannot be read back, and the row it draws is what
   * says to connect again.
   */
  #decryptTokens(cipherText: string): AccountTokens | undefined {
    const cipher = this.#cipher;

    if (!cipher) return undefined;

    const plain = Result.flatMap(Base64.decode(cipherText), (bytes) =>
      Result.try(() => cipher.decrypt(bytes)),
    );

    if (Result.isFailure(plain)) return undefined;

    return Result.getOrUndefined(decodeAccountTokens(plain.success));
  }

  /**
   * Shares one read, but lets a transient failure retry next time. The gate is
   * what shares it: a second reader waits for the first read rather than
   * making its own, and a read that failed leaves nothing held, so the next
   * one tries the file again rather than turning an I/O failure into writable
   * defaults.
   */
  #load(): Effect.Effect<PersistedSettings, PlatformError> {
    return this.#reads.withPermits(1)(
      Effect.suspend(() =>
        this.#held
          ? Effect.succeed(this.#held)
          : Effect.tap(this.#readPersisted(), (persisted) =>
              Effect.sync(() => {
                this.#held = persisted;
              }),
            ),
      ),
    );
  }

  /**
   * Reads the file again and holds what it says now, for when it may have
   * been written by someone else: before every write, and when the shell
   * says another writer changed it (`SettingsChangedElsewhere`). A read that
   * fails leaves the held copy as it was.
   */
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
          this.#held = persisted;
        }),
      ),
    );
  }

  #readPersisted(): Effect.Effect<PersistedSettings, PlatformError> {
    return Effect.map(this.#onFileSystem(readSettingsFileText(this.#directory())), (source) => {
      this.#carried = {};

      if (source === undefined) return defaultPersistedSettings();
      // A corrupt settings file is replaced by the next write rather than
      // failing app start, so it falls back to defaults exactly as an absent
      // file does, and carries nothing.
      const parsed = parsePersistedSettings(source, this.#keepsOwnAccount());

      if (parsed === undefined) return defaultPersistedSettings();
      this.#carried = carriedSettingsFields(source);

      return parsed;
    });
  }

  /**
   * Only ever run inside `#mutate`'s gate, so writes cannot interleave. The
   * carried keys never share a name with a declared one, so nothing this
   * build writes is overridden by them.
   */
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

  /**
   * The file system this store was handed, provided to its own reads and
   * writes, so a caller of any method above is left nothing to provide.
   */
  #onFileSystem<A>(
    effect: Effect.Effect<A, PlatformError, FileSystem.FileSystem | Path.Path>,
  ): Effect.Effect<A, PlatformError> {
    return effect.pipe(
      Effect.provideService(FileSystem.FileSystem, this.#fileSystem),
      Effect.provideService(Path.Path, this.#path),
    );
  }
}
