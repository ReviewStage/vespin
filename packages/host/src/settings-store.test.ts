import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { LINK_OPEN } from "@repo/features/link-open";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import { MODEL_PROVIDER, type ModelsAnswer } from "@repo/features/models-wire";
import { LIVE_VOICE } from "@repo/features/voices";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type AccountPreferenceField,
  type AccountPreferences,
  AGENT_ENTER,
  APP_SETTING_FIELDS,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  type AppSettingValue,
  accountPreferencesFromParts,
  accountPreferencesParts,
  COMMIT_AUTHOR,
  EXPERIMENT,
  type ExperimentChoices,
  KEEP_AWAKE,
  PULL_REQUEST_OPEN,
  SETTINGS_RESET_SCOPE,
  SOUND_WHEN,
  snapshotAccountPreferences,
  THEME,
} from "@repo/settings";
import {
  DIFF_FONT,
  DIFF_INDICATORS,
  DIFF_LAYOUT,
  DIFF_LINE_HEIGHT,
  INLINE_DIFF,
} from "@repo/settings/diff-view";
import {
  type AppSettings,
  appSettingsView,
  type SettingsResetScope,
  type SettingsUpdateResult,
} from "@repo/settings/wire";
import { isRecord, unparsedWire } from "@repo/wire";
import { COMPLETION_SOUND } from "@repo/wire/app-settings";
import { temporaryDirectory } from "@repo/wire/testing";
import { Context, Deferred, Effect, Fiber } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { systemError } from "effect/PlatformError";
import { test } from "vitest";
import {
  EncryptedStorageUnavailable,
  type KeptProductEventDay,
  type SecretCipher,
  SettingsStore,
  type SettingsStoreOptions,
  type StoredAccount,
  TOKENS_IN_VAULT,
  type TokenVault,
} from "./settings-store.js";
import { TEST_CIPHER_PREFIX, testCipher } from "./testing/test-cipher.js";

const SETTINGS_FILE_NAME = "settings.json";

/** The account every test that needs one signs in, tokens and display identity together. */
const TEST_ACCOUNT = {
  accessToken: "access-token-secret",
  refreshToken: "refresh-token-secret",
  email: "developer@example.com",
  name: "Developer",
  provider: "github",
} as const satisfies StoredAccount;

/** Text sealed by `testCipher` as an earlier build kept it at rest: Node's standard base64 of the cipher's bytes. */
function sealed(plainText: string): string {
  return Buffer.from(`${TEST_CIPHER_PREFIX}${plainText}`, "utf8").toString("base64");
}

/** The file system every store this suite opens reads and writes through. */
const FILE_SYSTEM: FileSystem.FileSystem = Effect.runSync(
  Effect.provide(FileSystem.FileSystem, NodeFileSystem.layer),
);

/** The path service beside it, on the same terms. */
const PATH: Path.Path = Effect.runSync(Effect.provide(Path.Path, NodePath.layer));

/**
 * The services this suite's own promise face runs the store's effects under: the
 * store's own methods are effects, and this suite holds them as the promises
 * its assertions are written against, a shape kept for the suite alone,
 * where the run-outside-an-edge rule does not reach (tests are exempt by
 * extension).
 */
const SERVICES: Context.Context<never> = Context.empty();

/**
 * The store's own methods, as this suite's assertions are written against
 * them — every one this file calls, never the store's whole face.
 */
interface PromisedSettingsStore {
  get<Field extends AppSettingField>(field: Field): Promise<AppSettingValue<Field>>;
  set<Field extends AppSettingField>(
    field: Field,
    value: AppSettingValue<Field>,
  ): Promise<SettingsUpdateResult>;
  snapshot(): Promise<AppSettings>;
  resetSettings(scope: SettingsResetScope): Promise<SettingsUpdateResult>;
  readAccount(): Promise<StoredAccount | undefined>;
  accountSnapshot(): Promise<AccountSnapshot>;
  setAccount(account: StoredAccount): Promise<AccountSnapshot>;
  clearAccount(): Promise<AccountSnapshot>;
  accountPreferences(): Promise<AccountPreferences>;
  applyAccountPreferences(
    settings: AccountPreferences,
    expected?: { accountEmail: string; preferences: AccountPreferences },
  ): Promise<SettingsUpdateResult & { changed: readonly AccountPreferenceField[] }>;
  accountPreferencesSyncBaseline(accountEmail: string): Promise<AccountPreferences | undefined>;
  setAccountPreferencesSyncBaseline(
    accountEmail: string,
    preferences: AccountPreferences,
  ): Promise<boolean>;
  retireStoredApiKeys(): Promise<void>;
  cacheExperiments(accountEmail: string, choices: ExperimentChoices): Promise<boolean>;
  keptModels(userId: string): Promise<ModelsAnswer | undefined>;
  keepModels(userId: string, answer: ModelsAnswer): Promise<void>;
  lastProductEventDay(
    name: string,
    discriminator: string,
    account: string,
  ): Promise<string | undefined>;
  keepProductEventDay(kept: KeptProductEventDay): Promise<void>;
}

function awaitedStoreOf(
  store: SettingsStore,
  services: Context.Context<never>,
): PromisedSettingsStore {
  const awaited = <Value>(effect: Effect.Effect<Value, unknown>): Promise<Value> =>
    Effect.runPromiseWith(services)(effect);

  return {
    get: (field) => awaited(store.get(field)),
    set: (field, value) => awaited(store.set(field, value)),
    snapshot: () => awaited(store.snapshot()),
    resetSettings: (scope) => awaited(store.resetSettings(scope)),
    readAccount: () => awaited(store.readAccount()),
    accountSnapshot: () => awaited(store.accountSnapshot()),
    setAccount: (account) => awaited(store.setAccount(account)),
    clearAccount: () => awaited(store.clearAccount()),
    accountPreferences: () => awaited(store.accountPreferences()),
    applyAccountPreferences: (settings, expected) =>
      awaited(store.applyAccountPreferences(settings, expected)),
    accountPreferencesSyncBaseline: (accountEmail) =>
      awaited(store.accountPreferencesSyncBaseline(accountEmail)),
    setAccountPreferencesSyncBaseline: (accountEmail, preferences) =>
      awaited(store.setAccountPreferencesSyncBaseline(accountEmail, preferences)),
    retireStoredApiKeys: () => awaited(store.retireStoredApiKeys()),
    cacheExperiments: (accountEmail, choices) =>
      awaited(store.cacheExperiments(accountEmail, choices)),
    keptModels: (userId) => awaited(store.keptModels(userId)),
    keepModels: (userId, answer) => awaited(store.keepModels(userId, answer)),
    lastProductEventDay: (name, discriminator, account) =>
      awaited(store.lastProductEventDay(name, discriminator, account)),
    keepProductEventDay: (kept) => awaited(store.keepProductEventDay(kept)),
  };
}

function storeIn(
  directory: string,
  options: {
    cipher?: SecretCipher;
    tokenVault?: TokenVault;
  } = {},
): PromisedSettingsStore {
  const config: SettingsStoreOptions = {
    directory: () => directory,
    cipher: options.cipher ?? testCipher(),
    fileSystem: FILE_SYSTEM,
    path: PATH,
    ...(options.tokenVault === undefined ? undefined : { tokenVault: options.tokenVault }),
  };

  return awaitedStoreOf(new SettingsStore(config), SERVICES);
}

/** A vault in memory, as the iPhone's Keychain keeps the tokens' text, and one that refuses every write where `refuses` says so. */
function memoryVault(refuses = false): TokenVault & { readonly held: () => string | undefined } {
  let held: string | undefined;

  return {
    held: () => held,
    read: Effect.sync(() => held),
    write: (tokens) =>
      refuses
        ? Effect.fail(new EncryptedStorageUnavailable())
        : Effect.sync(() => {
            held = tokens;
          }),
    clear: Effect.sync(() => {
      held = undefined;
    }),
  };
}

async function readSettingsFile(directory: string): Promise<string> {
  return fs.readFile(path.join(directory, SETTINGS_FILE_NAME), "utf8");
}

/**
 * A value each setting can hold that is not the value it falls back to, so a
 * write can be told from the state it replaced. The table is total over
 * `APP_SETTING_FIELDS`, so a setting added without one fails to compile rather
 * than going quietly untested.
 */
const SAMPLE_VALUE = {
  // System is what an absent theme falls back to, so Dark is the explicit
  // choice that has to survive a reopen as itself.
  theme: THEME.DARK,
  zoom: 150,
  openAtLogin: false,
  preferBuiltInMicrophone: false,
  // Ask is the default, so Never is the choice that has to survive a reopen.
  macCommands: MACHINE_COMMAND_MODE.NEVER,
  // While agents work is the default, so While plugged in is the choice that has to survive a reopen.
  keepAwake: KEEP_AWAKE.PLUGGED_IN,
  // Steer is the default, so Queue is the choice that has to survive a reopen.
  agentEnter: AGENT_ENTER.QUEUE,
  // On is the default, so agents kept off this Mac's apps is the choice that has to survive a reopen.
  computerUse: false,
  // No app is the default, so an app answered Always allow for is the state that has to survive a reopen.
  computerUseApps: '["com.apple.iphonesimulator"]',
  // You with our bot as co-author is the default, so the bot alone is the choice that has to survive a reopen.
  commitAuthor: COMMIT_AUTHOR.APP,
  // Full access is the default, so Ask for approval is the choice that has to survive a reopen.
  agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
  // Not yet is the default, so finished is the state that has to survive a reopen.
  setupFinished: true,
  // Not yet started is the default, so a place midway through a team's setup is the state that has to survive a reopen.
  setupPlace: '{"audience":"team","at":2,"team":"workspace-ada"}',
  // Off is the default, so playing in the background is the choice that has to survive a reopen.
  soundWhen: SOUND_WHEN.BACKGROUND,
  // The chime is the default, so another sound is the choice that has to survive a reopen.
  completionSound: COMPLETION_SOUND.QUACK,
  // The knock is the ask's default, so another sound is the choice that has to survive a reopen.
  askSound: COMPLETION_SOUND.QUESTION,
  // Marin is the default, so another voice is the choice that has to survive a reopen.
  voice: LIVE_VOICE.CEDAR,
  // Off is the default, so a notification turned on is the choice that has to survive a reopen.
  turnNotifications: true,
  // Unanswered is the default, so answers given in setup's survey are the state that has to survive a reopen.
  onboardingSurvey: '{"referral":"other","referralOther":"A meetup","role":"founder"}',
  introsSeen: '["inbox"]',
  githubWakesOff: '["comment"]',
  newAgentServersOff: '["posthog"]',
  // On is the default, so an Inbox turned off is the choice that has to survive a reopen.
  inbox: false,
  // Each diff setting away from its default, the look a review tool's reader picked.
  lineNumbers: false,
  wordWrap: false,
  diffLayout: DIFF_LAYOUT.SPLIT,
  diffIndicators: DIFF_INDICATORS.CLASSIC,
  inlineDiff: INLINE_DIFF.CHAR,
  diffBackgrounds: false,
  diffDarkTheme: "dracula",
  diffLightTheme: "one-light",
  diffFont: DIFF_FONT.MENLO,
  diffFontSize: "13",
  diffLineHeight: DIFF_LINE_HEIGHT.SPACIOUS,
  diffLigatures: true,
  diffMinimizeComments: true,
  linkOpen: LINK_OPEN.MAC_APP,
  // The tab is the default, so GitHub is the choice that has to survive a reopen.
  pullRequestOpen: PULL_REQUEST_OPEN.GITHUB,
  openNewTask: false,
  // A packaged build shares usage data unless told not to, so Off is the choice.
  usageData: false,
} satisfies { [Field in AppSettingField]: NonNullable<AppSettingValue<Field>> };

test("every setting starts at its default, survives a reopen, and can be cleared", async (t) => {
  for (const field of APP_SETTING_FIELDS) {
    const fallback = APP_SETTING_SCHEMA[field].guard(undefined).value;
    const sample = SAMPLE_VALUE[field];
    const directory = await temporaryDirectory(t, "settings-");
    const store = storeIn(directory);

    assert.deepEqual(await store.get(field), fallback, `${field} did not start at its default`);

    const written = await store.set(field, sample);
    assert.equal(written.reason, undefined, field);
    assert.deepEqual(await store.get(field), sample, field);
    assert.deepEqual(
      await storeIn(directory).get(field),
      sample,
      `${field} did not survive a reopen`,
    );
    assert.deepEqual(
      appSettingsView(written.settings)[field],
      sample,
      `${field} was not drawn as it was stored`,
    );

    // Clearing is the absence of a choice, not a stored empty value, so a
    // setting that can be unset reads as unset again from a reopened file.
    if (APP_SETTING_SCHEMA[field].guard(undefined).valid) {
      await store.set(field, undefined);
      assert.deepEqual(
        await storeIn(directory).get(field),
        fallback,
        `${field} did not clear back to its default`,
      );
    }
  }
});

it.effect(
  "a reset returns its group to the defaults but for the fields it keeps, which stand as the file holds them",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");

      const opened = () =>
        new SettingsStore({
          directory: () => directory,
          cipher: testCipher(),
          fileSystem: FILE_SYSTEM,
          path: PATH,
        });

      const store = opened();
      yield* store.set("theme", THEME.DARK);
      yield* store.set("zoom", 125);

      const reset = yield* store.resetSettings(SETTINGS_RESET_SCOPE.APPEARANCE, ["zoom"]);

      assert.equal(reset.reason, undefined);
      const reopened = opened();
      // The theme's choice is forgotten, so it reads as no choice at all.
      assert.equal(yield* reopened.get("theme"), undefined);
      assert.equal(yield* reopened.get("zoom"), 125);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "Open Vespin at login, which stands on This Mac, keeps the choice already stored through a reopen and through Appearance's reset",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");

      const opened = () =>
        new SettingsStore({
          directory: () => directory,
          cipher: testCipher(),
          fileSystem: FILE_SYSTEM,
          path: PATH,
        });

      yield* opened().set("openAtLogin", false);
      yield* opened().set("theme", THEME.DARK);

      const reset = yield* opened().resetSettings(SETTINGS_RESET_SCOPE.APPEARANCE, []);

      assert.equal(reset.reason, undefined);
      const reopened = opened();
      assert.equal(yield* reopened.get("theme"), undefined);
      assert.equal(yield* reopened.get("openAtLogin"), false);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "usage data is shared by default in a packaged build, not in a run from source, and as chosen in either",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");

      const opened = (packaged: boolean) =>
        new SettingsStore({
          directory: () => directory,
          cipher: testCipher(),
          packaged,
          fileSystem: FILE_SYSTEM,
          path: PATH,
        });

      const shared = (packaged: boolean) =>
        Effect.map(opened(packaged).snapshot(), (snapshot) => snapshot.stored.usageData);

      assert.equal(yield* shared(true), true);
      assert.equal(yield* shared(false), false);

      yield* opened(false).set("usageData", true);
      assert.equal(yield* shared(false), true);
      yield* opened(true).set("usageData", false);
      assert.equal(yield* shared(true), false);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

test("the Mac commands switch an earlier build stored reads as a mode: on as Ask, off as Never", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).set("macCommands", MACHINE_COMMAND_MODE.ALWAYS);
  const file = path.join(directory, SETTINGS_FILE_NAME);
  const stored = await readSettingsFile(directory);
  assert.ok(stored.includes(`"${MACHINE_COMMAND_MODE.ALWAYS}"`));

  await fs.writeFile(file, stored.replace(`"${MACHINE_COMMAND_MODE.ALWAYS}"`, "true"));
  assert.equal(await storeIn(directory).get("macCommands"), MACHINE_COMMAND_MODE.ASK);

  await fs.writeFile(file, stored.replace(`"${MACHINE_COMMAND_MODE.ALWAYS}"`, "false"));
  assert.equal(await storeIn(directory).get("macCommands"), MACHINE_COMMAND_MODE.NEVER);
});

test.for([
  { setting: "the notifications switch", field: "agentNotifications" },
  { setting: "Run agents on this Mac", field: "localAgents" },
  { setting: "Each repository's run command", field: "macRepositories" },
])(
  "$setting, which an earlier build stored, is let go unread, and the choices beside it stay",
  async ({ field }, t) => {
    const directory = await temporaryDirectory(t, "settings-");
    await storeIn(directory).set("theme", THEME.DARK);
    const file = path.join(directory, SETTINGS_FILE_NAME);
    const stored = JSON.parse(await readSettingsFile(directory));
    await fs.writeFile(file, JSON.stringify({ ...stored, [field]: false }));

    const reopened = storeIn(directory);
    assert.equal(await reopened.get("theme"), THEME.DARK);
    assert.equal(field in appSettingsView(await reopened.snapshot()), false);
  },
);

test("every provider key an earlier build stored is dropped, and the choices beside it stay", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).set("theme", THEME.DARK);
  const file = path.join(directory, SETTINGS_FILE_NAME);
  const stored = JSON.parse(await readSettingsFile(directory));
  await fs.writeFile(
    file,
    JSON.stringify({ ...stored, apiKeys: { "provider-a": "c2VhbGVk", "provider-b": "c2VhbGVk" } }),
  );

  const reopened = storeIn(directory);
  await reopened.retireStoredApiKeys();

  const written = JSON.parse(await readSettingsFile(directory));
  assert.equal("apiKeys" in written, false);
  assert.equal(await storeIn(directory).get("theme"), THEME.DARK);
});

test("a stored account and a chosen preference survive each other's writes", async (t) => {
  for (const field of APP_SETTING_FIELDS) {
    const directory = await temporaryDirectory(t, "settings-");
    const store = storeIn(directory);
    const replacement = { ...TEST_ACCOUNT, accessToken: "access-token-replacement" };

    await store.setAccount(TEST_ACCOUNT);
    await store.set(field, SAMPLE_VALUE[field]);
    await store.setAccount(replacement);

    const reopened = storeIn(directory);
    assert.deepEqual(await reopened.readAccount(), replacement, `${field} disturbed the account`);
    assert.deepEqual(await reopened.get(field), SAMPLE_VALUE[field], `${field} did not survive`);
  }
});

test("the day a usage count was sent survives a reopen and a sign-out, by account, and only the newest day stays", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);
  const dayActive = { name: "app:day_active", discriminator: "day" } as const;

  await store.setAccount(TEST_ACCOUNT);
  await store.keepProductEventDay({ ...dayActive, account: "ada@app.test", day: "2026-08-19" });
  await store.keepProductEventDay({ ...dayActive, account: "grace@app.test", day: "2026-08-19" });
  await store.clearAccount();

  const reopened = storeIn(directory);
  assert.equal(
    await reopened.lastProductEventDay("app:day_active", "day", "ada@app.test"),
    "2026-08-19",
  );
  assert.equal(
    await reopened.lastProductEventDay("app:day_active", "day", "grace@app.test"),
    "2026-08-19",
  );
  assert.equal(await reopened.lastProductEventDay("app:launch", "day", "ada@app.test"), undefined);

  await reopened.keepProductEventDay({ ...dayActive, account: "ada@app.test", day: "2026-08-20" });
  const nextDay = storeIn(directory);
  assert.equal(
    await nextDay.lastProductEventDay("app:day_active", "day", "ada@app.test"),
    "2026-08-20",
  );
  assert.equal(
    await nextDay.lastProductEventDay("app:day_active", "day", "grace@app.test"),
    undefined,
  );
  assert.ok(!(await readSettingsFile(directory)).includes("grace@app.test"));
});

test("round-trips an encrypted account without exposing either token in snapshots", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);

  const snapshot = await store.setAccount(TEST_ACCOUNT);
  const reopened = storeIn(directory);
  const stats = await fs.stat(path.join(directory, SETTINGS_FILE_NAME));
  const contents = await readSettingsFile(directory);

  assert.deepEqual(snapshot, {
    status: ACCOUNT_STATUS.SIGNED_IN,
    email: TEST_ACCOUNT.email,
    name: TEST_ACCOUNT.name,
    provider: TEST_ACCOUNT.provider,
  });
  assert.deepEqual(await reopened.readAccount(), TEST_ACCOUNT);
  // At rest the tokens are ciphertext, private to the owner, and never plain.
  assert.equal(stats.mode & 0o777, 0o600);
  assert.equal(contents.includes(TEST_ACCOUNT.accessToken), false);
  assert.equal(contents.includes(TEST_ACCOUNT.refreshToken), false);
  const settings = JSON.stringify(await reopened.snapshot());
  assert.equal(settings.includes(TEST_ACCOUNT.accessToken), false);
  assert.equal(settings.includes(TEST_ACCOUNT.refreshToken), false);
});

test("an account's ciphertext is kept as the standard base64 of the cipher's bytes, as earlier builds wrote it", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);

  const written = unparsedWire(JSON.parse(await readSettingsFile(directory)));
  const tokens = { accessToken: TEST_ACCOUNT.accessToken, refreshToken: TEST_ACCOUNT.refreshToken };

  assert.ok(isRecord(written) && isRecord(written.account), "the file holds an account");
  assert.equal(written.account.tokenCipher, sealed(JSON.stringify(tokens)));
});

test("where the platform keeps the tokens, the settings file keeps only who is signed in, and a sign-out clears the vault", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const vault = memoryVault();
  await storeIn(directory, { tokenVault: vault }).setAccount(TEST_ACCOUNT);

  const contents = await readSettingsFile(directory);
  const reopened = storeIn(directory, { tokenVault: vault });

  assert.deepEqual(await reopened.readAccount(), TEST_ACCOUNT);
  assert.equal(contents.includes(TEST_ACCOUNT.accessToken), false);
  assert.equal(contents.includes(TEST_ACCOUNT.refreshToken), false);
  assert.equal(contents.includes(TEST_ACCOUNT.email), true);

  await reopened.clearAccount();

  assert.equal(vault.held(), undefined);
  assert.equal(await storeIn(directory, { tokenVault: vault }).readAccount(), undefined);
});

test("tokens an older build sealed are moved into the vault on the first read, so an update signs no one out", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);
  const vault = memoryVault();

  assert.deepEqual(await storeIn(directory, { tokenVault: vault }).readAccount(), TEST_ACCOUNT);

  const written = unparsedWire(JSON.parse(await readSettingsFile(directory)));
  assert.ok(isRecord(written) && isRecord(written.account), "the file holds an account");
  assert.equal(written.account.tokenCipher, TOKENS_IN_VAULT);

  // Note that the next launch reads the tokens from the vault alone, under a cipher that opens nothing.
  const opensNothing: SecretCipher = {
    ...testCipher(),
    decrypt: () => {
      throw new Error("The old key is gone.");
    },
  };

  assert.deepEqual(
    await storeIn(directory, { tokenVault: vault, cipher: opensNothing }).readAccount(),
    TEST_ACCOUNT,
  );
});

test("a vault that refuses the move leaves the sealed tokens as they were, read again at the next launch", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);
  const before = await readSettingsFile(directory);

  assert.deepEqual(
    await storeIn(directory, { tokenVault: memoryVault(true) }).readAccount(),
    TEST_ACCOUNT,
  );
  assert.equal(await readSettingsFile(directory), before);
});

/** The suite's file system, but with every write of a file failing while `failing.writes` is set, as a full disk does. */
function failingWrites(failing: { writes: boolean }): FileSystem.FileSystem {
  return {
    ...FILE_SYSTEM,
    writeFileString: (filePath, data, options) =>
      failing.writes
        ? Effect.fail(
            systemError({
              // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
              _tag: "Unknown",
              module: "FileSystem",
              method: "writeFileString",
              pathOrDescriptor: filePath,
              cause: Object.assign(new Error("ENOSPC: no space left on device"), {
                code: "ENOSPC",
              }),
            }),
          )
        : FILE_SYSTEM.writeFileString(filePath, data, options),
  };
}

/** A store over `directory` whose writes fail while `failing.writes` is set. */
function storeWithFailingWrites(
  directory: string,
  failing: { writes: boolean },
  tokenVault: TokenVault,
): SettingsStore {
  return new SettingsStore({
    directory: () => directory,
    cipher: testCipher(),
    tokenVault,
    fileSystem: failingWrites(failing),
    path: PATH,
  });
}

it.effect(
  "a move whose record cannot be written still reads the account, and moves again next time",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");
      const failing = { writes: false };
      const vault = memoryVault();
      yield* new SettingsStore({
        directory: () => directory,
        cipher: testCipher(),
        fileSystem: FILE_SYSTEM,
        path: PATH,
      }).setAccount(TEST_ACCOUNT);

      failing.writes = true;
      assert.deepEqual(
        yield* storeWithFailingWrites(directory, failing, vault).readAccount(),
        TEST_ACCOUNT,
      );
      failing.writes = false;

      assert.deepEqual(
        yield* storeWithFailingWrites(directory, failing, vault).readAccount(),
        TEST_ACCOUNT,
      );

      const written = unparsedWire(
        JSON.parse(yield* Effect.promise(() => readSettingsFile(directory))),
      );

      assert.ok(isRecord(written) && isRecord(written.account), "the file holds an account");
      assert.equal(written.account.tokenCipher, TOKENS_IN_VAULT);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a sign-in whose record cannot be written never pairs the account kept with the new account's tokens",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");
      const failing = { writes: false };
      const vault = memoryVault();
      const store = storeWithFailingWrites(directory, failing, vault);
      yield* store.setAccount(TEST_ACCOUNT);

      const other = {
        accessToken: "other-access",
        refreshToken: "other-refresh",
        email: "other@example.com",
        provider: "github",
      } as const satisfies StoredAccount;

      failing.writes = true;
      yield* Effect.flip(store.setAccount(other));
      failing.writes = false;

      const read = yield* storeWithFailingWrites(directory, failing, vault).readAccount();
      assert.notEqual(read?.accessToken, other.accessToken);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "a renewal whose tokens cannot be written keeps them for the run and writes them on a later read, so the rotated-away pair is never presented again",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");
      const failing = { writes: false };
      const kept = memoryVault();

      // Note that the Keychain refuses while the disk does, which is the write a lost renewal can't do without.
      const vault: TokenVault = {
        ...kept,
        write: (tokens) =>
          failing.writes ? Effect.fail(new EncryptedStorageUnavailable()) : kept.write(tokens),
      };

      const store = storeWithFailingWrites(directory, failing, vault);
      yield* store.setAccount(TEST_ACCOUNT);

      // Note that the renewal also renames the account, so a reopen that reads it proves the file was written, not only the vault.
      const renewed = {
        ...TEST_ACCOUNT,
        name: "Renewed Name",
        accessToken: "renewed-access",
        refreshToken: "renewed-refresh",
      } as const satisfies StoredAccount;

      failing.writes = true;
      // Note that a sign-in again for the same account isn't a renewal: its failed write fails, so its own cleanup runs.
      yield* Effect.flip(store.setAccount(renewed));
      yield* store.setAccount(renewed, { renewal: true });
      assert.deepEqual(yield* store.readAccount(), renewed);
      failing.writes = false;

      assert.deepEqual(yield* store.readAccount(), renewed);
      assert.deepEqual(
        yield* storeWithFailingWrites(directory, failing, vault).readAccount(),
        renewed,
      );
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a renewal whose cipher throws keeps its tokens for the run rather than lose them", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("settings-");
    const throwing = { encrypt: false };
    const cipher = testCipher();

    const store = new SettingsStore({
      directory: () => directory,
      cipher: {
        ...cipher,
        encrypt: (plainText) => {
          if (throwing.encrypt) throw new Error("The Keychain refused the key.");

          return cipher.encrypt(plainText);
        },
      },
      fileSystem: FILE_SYSTEM,
      path: PATH,
    });

    yield* store.setAccount(TEST_ACCOUNT);

    const renewed = {
      ...TEST_ACCOUNT,
      accessToken: "renewed-access",
      refreshToken: "renewed-refresh",
    } as const satisfies StoredAccount;

    throwing.encrypt = true;
    yield* store.setAccount(renewed, { renewal: true });

    assert.deepEqual(yield* store.readAccount(), renewed);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

test("tokens a failed sign-out or an uninstall left in the vault are cleared by the next read that finds no one signed in", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const vault = memoryVault();
  await Effect.runPromise(vault.write("left behind"));

  assert.equal(await storeIn(directory, { tokenVault: vault }).readAccount(), undefined);
  assert.equal(vault.held(), undefined);
});

it.effect("a read begun before a renewal never answers the tokens the renewal replaced", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("settings-");
    const kept = memoryVault();
    const reading = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    yield* new SettingsStore({
      directory: () => directory,
      cipher: testCipher(),
      tokenVault: kept,
      fileSystem: FILE_SYSTEM,
      path: PATH,
    }).setAccount(TEST_ACCOUNT);

    // Note that the vault holds its first read open, with the text it held before the renewal, until the renewal has written.
    let first = true;

    const vault: TokenVault = {
      ...kept,
      read: Effect.suspend(() => {
        if (!first) return kept.read;
        first = false;
        const before = kept.held();

        return Deferred.succeed(reading, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.as(before),
        );
      }),
    };

    const store = new SettingsStore({
      directory: () => directory,
      cipher: testCipher(),
      tokenVault: vault,
      fileSystem: FILE_SYSTEM,
      path: PATH,
    });

    const renewed = {
      ...TEST_ACCOUNT,
      accessToken: "renewed-access",
      refreshToken: "renewed-refresh",
    } as const satisfies StoredAccount;

    const stale = yield* Effect.forkChild(store.readAccount());
    yield* Deferred.await(reading);
    yield* store.setAccount(renewed, { renewal: true });
    yield* Deferred.succeed(release, undefined);
    assert.deepEqual(yield* Fiber.join(stale), renewed);
    assert.deepEqual(yield* store.readAccount(), renewed);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect("a sign-out while an older build's tokens are moving leaves no tokens in the vault", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("settings-");
    yield* new SettingsStore({
      directory: () => directory,
      cipher: testCipher(),
      fileSystem: FILE_SYSTEM,
      path: PATH,
    }).setAccount(TEST_ACCOUNT);
    const entered = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    let held: string | undefined;

    // Note that the vault holds the move's write open until the sign-out has started.
    const vault: TokenVault = {
      read: Effect.sync(() => held),
      write: (tokens) =>
        Deferred.succeed(entered, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.andThen(
            Effect.sync(() => {
              held = tokens;
            }),
          ),
        ),
      clear: Effect.sync(() => {
        held = undefined;
      }),
    };

    const store = new SettingsStore({
      directory: () => directory,
      cipher: testCipher(),
      tokenVault: vault,
      fileSystem: FILE_SYSTEM,
      path: PATH,
    });

    const reading = yield* Effect.forkChild(store.readAccount());
    yield* Deferred.await(entered);
    const signingOut = yield* Effect.forkChild(store.clearAccount());
    yield* Effect.yieldNow;
    yield* Deferred.succeed(release, undefined);
    yield* Fiber.join(reading);
    yield* Fiber.join(signingOut);

    assert.equal(held, undefined);
    assert.equal(yield* store.readAccount(), undefined);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

test("the Mac's session rides sealed beside the OAuth tokens, and reads back with them", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");

  const withSession = {
    ...TEST_ACCOUNT,
    sessionToken: "session-token-secret.signature",
  } as const satisfies StoredAccount;

  await storeIn(directory).setAccount(withSession);

  const reopened = storeIn(directory);
  const contents = await readSettingsFile(directory);

  assert.deepEqual(await reopened.readAccount(), withSession);
  assert.equal(contents.includes(withSession.sessionToken), false);
  assert.equal(JSON.stringify(await reopened.snapshot()).includes(withSession.sessionToken), false);
  // A sign-in that stores no session leaves none behind from the last.
  await reopened.setAccount(TEST_ACCOUNT);
  assert.deepEqual(await storeIn(directory).readAccount(), TEST_ACCOUNT);
});

test("a stored account that signed in with Google still loads", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");

  const signedInWithGoogle = {
    ...TEST_ACCOUNT,
    provider: "google",
  } as const satisfies StoredAccount;

  await storeIn(directory).setAccount(signedInWithGoogle);

  const store = storeIn(directory);

  assert.deepEqual(await store.readAccount(), signedInWithGoogle);
  assert.deepEqual(await store.accountSnapshot(), {
    status: ACCOUNT_STATUS.SIGNED_IN,
    email: signedInWithGoogle.email,
    name: signedInWithGoogle.name,
    provider: "google",
  });
});

it.effect(
  "refuses to store an account when encrypted storage is unavailable, as a typed failure",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");

      const store = new SettingsStore({
        directory: () => directory,
        cipher: testCipher(false),
        fileSystem: FILE_SYSTEM,
        path: PATH,
      });

      const refused = yield* Effect.flip(store.setAccount(TEST_ACCOUNT));

      assert.equal(refused._tag, "EncryptedStorageUnavailable");
      assert.deepEqual(yield* store.accountSnapshot(), { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.equal(yield* FILE_SYSTEM.exists(path.join(directory, SETTINGS_FILE_NAME)), false);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

/** Preferences as they cross the wire: split into the snapshot's parts, through JSON, and joined again. */
function throughSnapshot(preferences: AccountPreferences): AccountPreferences | undefined {
  const wire = unparsedWire(JSON.parse(JSON.stringify(accountPreferencesParts(preferences))));

  return isRecord(wire) ? accountPreferencesFromParts(wire) : undefined;
}

test("a link choice made on one Mac reaches another through the snapshot", async (t) => {
  const chooser = storeIn(await temporaryDirectory(t, "settings-"));
  await chooser.setAccount(TEST_ACCOUNT);
  await chooser.set("linkOpen", LINK_OPEN.MAC_APP);

  const other = storeIn(await temporaryDirectory(t, "settings-"));
  await other.setAccount(TEST_ACCOUNT);
  const baseline = await other.accountPreferences();
  await other.setAccountPreferencesSyncBaseline(TEST_ACCOUNT.email, baseline);

  const remote = throughSnapshot(await chooser.accountPreferences());
  assert.ok(remote, "the snapshot's parts did not read back");

  const applied = await other.applyAccountPreferences(remote, {
    accountEmail: TEST_ACCOUNT.email,
    preferences: baseline,
  });

  assert.ok(applied.changed.includes("linkOpen"));
  assert.equal(await other.get("linkOpen"), LINK_OPEN.MAC_APP);
  assert.equal(appSettingsView(await other.snapshot()).linkOpen, LINK_OPEN.MAC_APP);
});

test("a Mac takes the web's newer link choice over the one it last synced, and keeps one it made since", async (t) => {
  const synced = { linkOpen: LINK_OPEN.BROWSER };
  const remote = { linkOpen: LINK_OPEN.MAC_APP };

  const untouched = storeIn(await temporaryDirectory(t, "settings-"));
  await untouched.setAccount(TEST_ACCOUNT);
  await untouched.set("linkOpen", LINK_OPEN.BROWSER);
  await untouched.applyAccountPreferences(
    snapshotAccountPreferences(remote, false, await untouched.accountPreferences()),
    { accountEmail: TEST_ACCOUNT.email, preferences: synced },
  );
  assert.equal(await untouched.get("linkOpen"), LINK_OPEN.MAC_APP);

  const changed = storeIn(await temporaryDirectory(t, "settings-"));
  await changed.setAccount(TEST_ACCOUNT);
  await changed.set("linkOpen", LINK_OPEN.BROWSER);
  await changed.applyAccountPreferences(
    snapshotAccountPreferences(remote, false, await changed.accountPreferences()),
    { accountEmail: TEST_ACCOUNT.email, preferences: {} },
  );
  assert.equal(await changed.get("linkOpen"), LINK_OPEN.BROWSER);
});

test("a first link choice made before the first sync is kept to be written, whether or not a shared part was written", async (t) => {
  for (const sharedWritten of [false, true]) {
    const mac = storeIn(await temporaryDirectory(t, "settings-"));
    await mac.setAccount(TEST_ACCOUNT);
    await mac.set("linkOpen", LINK_OPEN.MAC_APP);
    // Note that a first hydration takes the Mac's preferences as they stand for its baseline.
    const baseline = await mac.accountPreferences();

    await mac.applyAccountPreferences(
      snapshotAccountPreferences({}, sharedWritten, await mac.accountPreferences()),
      { accountEmail: TEST_ACCOUNT.email, preferences: baseline },
    );

    assert.equal(
      await mac.get("linkOpen"),
      LINK_OPEN.MAC_APP,
      `shared part written: ${sharedWritten}`,
    );
    assert.deepEqual(
      accountPreferencesParts(await mac.accountPreferences()).linkOpen,
      LINK_OPEN.MAC_APP,
    );
  }
});

test("a diff choice a Mac made before the account carried it gives way to the account's, and stands to be written where the account holds none", async (t) => {
  for (const remote of [{ diffLayout: DIFF_LAYOUT.UNIFIED }, {}]) {
    const directory = await temporaryDirectory(t, "settings-");
    const mac = storeIn(directory);
    await mac.setAccount(TEST_ACCOUNT);
    await mac.set("diffLayout", DIFF_LAYOUT.SPLIT);
    await mac.setAccountPreferencesSyncBaseline(TEST_ACCOUNT.email, {});
    // The baseline as a build before the diff display joined the account kept it, naming no fields.
    const file = path.join(directory, SETTINGS_FILE_NAME);
    const stored = JSON.parse(await readSettingsFile(directory));
    const { fields: _fields, ...older } = stored.accountPreferencesSync;
    await fs.writeFile(file, JSON.stringify({ ...stored, accountPreferencesSync: older }));

    const updated = storeIn(directory);
    const baseline = await updated.accountPreferencesSyncBaseline(TEST_ACCOUNT.email);
    assert.ok(baseline, "the older baseline did not read");

    await updated.applyAccountPreferences(
      snapshotAccountPreferences(remote, false, await updated.accountPreferences()),
      { accountEmail: TEST_ACCOUNT.email, preferences: baseline },
    );

    assert.equal(await updated.get("diffLayout"), remote.diffLayout ?? DIFF_LAYOUT.SPLIT);
  }
});

test("the experiments the service answered stand for the account signed in, across a reopen", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);
  await store.setAccount(TEST_ACCOUNT);
  const memoryOn = { [EXPERIMENT.MEMORY]: true };

  assert.deepEqual((await store.snapshot()).experiments, {});
  assert.equal(await store.cacheExperiments(TEST_ACCOUNT.email, memoryOn), true);
  assert.deepEqual((await store.snapshot()).experiments, memoryOn);
  assert.deepEqual((await storeIn(directory).snapshot()).experiments, memoryOn);

  // The same answer again changes nothing, and an answer for an account not signed in is no choice of this one's.
  assert.equal(await store.cacheExperiments(TEST_ACCOUNT.email, memoryOn), false);
  assert.equal(await store.cacheExperiments("someone-else@example.com", {}), false);
  assert.deepEqual((await store.snapshot()).experiments, memoryOn);
});

test("a sign-out, or another account's sign-in, leaves no experiment of the last account on", async (t) => {
  const memoryOn = { [EXPERIMENT.MEMORY]: true };

  const signedOut = await temporaryDirectory(t, "settings-");
  const store = storeIn(signedOut);
  await store.setAccount(TEST_ACCOUNT);
  await store.cacheExperiments(TEST_ACCOUNT.email, memoryOn);
  await store.clearAccount();
  assert.deepEqual((await store.snapshot()).experiments, {});
  await store.setAccount(TEST_ACCOUNT);
  assert.deepEqual((await storeIn(signedOut).snapshot()).experiments, {});

  const switched = await temporaryDirectory(t, "settings-");
  const other = storeIn(switched);
  await other.setAccount(TEST_ACCOUNT);
  await other.cacheExperiments(TEST_ACCOUNT.email, memoryOn);
  await other.setAccount({ ...TEST_ACCOUNT, email: "teammate@example.com" });
  assert.deepEqual((await storeIn(switched).snapshot()).experiments, {});
});

test("the models the service answered stand for the account signed in across a reopen, and a sign-out or another account's sign-in leaves none", async (t) => {
  const answer: ModelsAnswer = {
    models: [
      {
        id: "anthropic/claude-opus-5.5",
        name: "Claude Opus 5.5",
        provider: MODEL_PROVIDER.ANTHROPIC,
        efforts: ["high"],
      },
    ],
  };

  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);
  await store.setAccount(TEST_ACCOUNT);
  await store.keepModels("user-dana", answer);
  assert.deepEqual(await storeIn(directory).keptModels("user-dana"), answer);
  assert.equal(await store.keptModels("user-someone-else"), undefined);

  await store.clearAccount();
  await store.setAccount(TEST_ACCOUNT);
  assert.equal(await storeIn(directory).keptModels("user-dana"), undefined);

  await store.keepModels("user-dana", answer);
  await store.setAccount({ ...TEST_ACCOUNT, email: "teammate@example.com" });
  assert.equal(await storeIn(directory).keptModels("user-dana"), undefined);
});

it.effect("two stores on one file, as two browser tabs are, each keep the other's change", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("settings-tabs-");

    // A browser tab's store: the cookie session hands it no cipher.
    const tab = () =>
      new SettingsStore({
        directory: () => directory,
        cipher: undefined,
        fileSystem: FILE_SYSTEM,
        path: PATH,
      });

    const first = tab();
    const second = tab();
    // Both tabs have read the file before either writes.
    yield* first.snapshot();
    yield* second.snapshot();

    yield* first.set("theme", THEME.DARK);
    yield* second.set("zoom", 150);

    const reopened = (yield* tab().snapshot()).stored;
    assert.equal(reopened.theme, THEME.DARK);
    assert.equal(reopened.zoom, 150);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

it.effect(
  "the install's usage id is made once, and another tab that read the file before it was kept reads the same one",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-install-");

      const tab = () =>
        new SettingsStore({
          directory: () => directory,
          cipher: undefined,
          fileSystem: FILE_SYSTEM,
          path: PATH,
        });

      const first = tab();
      const second = tab();
      yield* first.snapshot();
      yield* second.snapshot();
      let made = 0;
      const createId = () => `install-${++made}`;

      assert.equal(yield* first.usageInstallId(createId), "install-1");
      assert.equal(yield* second.usageInstallId(createId), "install-1");
      assert.equal(yield* tab().usageInstallId(createId), "install-1");
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);

/** The suite's file system, but with every read of a file failing while `failing.reads` is set, as a disk's transient error does. */
function flakyReads(failing: { reads: boolean }): FileSystem.FileSystem {
  return {
    ...FILE_SYSTEM,
    readFileString: (filePath, encoding) =>
      failing.reads
        ? Effect.fail(
            systemError({
              // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- Effect's systemError takes its tag as data
              _tag: "Unknown",
              module: "FileSystem",
              method: "readFileString",
              pathOrDescriptor: filePath,
              cause: Object.assign(new Error("EIO: i/o error"), { code: "EIO" }),
            }),
          )
        : FILE_SYSTEM.readFileString(filePath, encoding),
  };
}

it.effect(
  "the file's one writer, as the desktop is, writes over its held copy when the read before a write fails, and one of several writers does not",
  () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectoryScoped("settings-");
      const failing = { reads: false };

      const storeOf = (writer?: string) =>
        new SettingsStore({
          directory: () => directory,
          cipher: undefined,
          fileSystem: flakyReads(failing),
          path: PATH,
          ...(writer === undefined ? undefined : { writer }),
        });

      const desktop = storeOf();
      const tab = storeOf("tab-1");
      yield* desktop.snapshot();
      yield* tab.snapshot();

      failing.reads = true;
      yield* desktop.set("theme", THEME.DARK);
      const refused = yield* Effect.flip(tab.set("zoom", 150));
      failing.reads = false;

      assert.equal(refused._tag, "PlatformError");
      const reopened = (yield* storeOf().snapshot()).stored;
      assert.equal(reopened.theme, THEME.DARK);
      assert.notEqual(reopened.zoom, 150);
    }).pipe(Effect.provide(NodeFileSystem.layer)),
);
