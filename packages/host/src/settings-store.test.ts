import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { LINK_OPEN } from "@repo/features/link-open";
import { MACHINE_COMMAND_MODE } from "@repo/features/machine-command-wire";
import type { ModelsAnswer } from "@repo/features/models-wire";
import { USAGE_DISPLAY_MODE } from "@repo/features/usage-display";
import { LIVE_VOICE } from "@repo/features/voices";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import {
  type AccountPreferenceField,
  type AccountPreferences,
  AGENT_ENTER,
  APP_SETTING_FIELDS,
  type AppSettingField,
  type AppSettingValue,
  COMMIT_AUTHOR,
  type ExperimentChoices,
  KEEP_AWAKE,
  PULL_REQUEST_OPEN,
  SOUND_WHEN,
  snapshotAccountPreferences,
  THEME,
  WORKING_STYLE,
} from "@repo/settings";
import {
  DIFF_FONT,
  DIFF_INDICATORS,
  DIFF_LAYOUT,
  DIFF_LINE_HEIGHT,
  INLINE_DIFF,
} from "@repo/settings/diff-view";
import type { AppSettings, SettingsUpdateResult } from "@repo/settings/wire";
import { isRecord, unparsedWire } from "@repo/wire";
import { COMPLETION_SOUND } from "@repo/wire/app-settings";
import { temporaryDirectory } from "@repo/wire/testing";
import { Context, Effect } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { systemError } from "effect/PlatformError";
import { expect, test } from "vitest";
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
import { testCipher } from "./testing/test-cipher.js";

const SETTINGS_FILE_NAME = "settings.json";

const TEST_ACCOUNT = {
  accessToken: "access-token-secret",
  refreshToken: "refresh-token-secret",
  email: "developer@example.com",
  name: "Developer",
  provider: "github",
} as const satisfies StoredAccount;

const FILE_SYSTEM: FileSystem.FileSystem = Effect.runSync(
  Effect.provide(FileSystem.FileSystem, NodeFileSystem.layer),
);

const PATH: Path.Path = Effect.runSync(Effect.provide(Path.Path, NodePath.layer));

const SERVICES: Context.Context<never> = Context.empty();

interface ModelsKey {
  readonly userId: string;
  readonly workspaceId: string;
}

interface PromisedSettingsStore {
  get<Field extends AppSettingField>(field: Field): Promise<AppSettingValue<Field>>;
  set<Field extends AppSettingField>(
    field: Field,
    value: AppSettingValue<Field>,
  ): Promise<SettingsUpdateResult>;
  snapshot(): Promise<AppSettings>;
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
  showWorkspace(
    accountEmail: string,
    workspaceId: string,
  ): Promise<{ moved: boolean; changed: readonly AccountPreferenceField[] }>;
  shownWorkspace(): Promise<string | undefined>;
  retireStoredApiKeys(): Promise<void>;
  cacheExperiments(accountEmail: string, choices: ExperimentChoices): Promise<boolean>;
  keptModels(key: ModelsKey): Promise<ModelsAnswer | undefined>;
  keepModels(key: ModelsKey, answer: ModelsAnswer): Promise<void>;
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
    showWorkspace: (accountEmail, workspaceId) =>
      awaited(store.showWorkspace(accountEmail, workspaceId)),
    shownWorkspace: () => awaited(store.shownWorkspace()),
    retireStoredApiKeys: () => awaited(store.retireStoredApiKeys()),
    cacheExperiments: (accountEmail, choices) =>
      awaited(store.cacheExperiments(accountEmail, choices)),
    keptModels: (key) => awaited(store.keptModels(key)),
    keepModels: (key, answer) => awaited(store.keepModels(key, answer)),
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

const SAMPLE_VALUE = {
  theme: THEME.DARK,
  zoom: 150,
  openAtLogin: false,
  installUpdates: false,
  preferBuiltInMicrophone: false,
  macCommands: MACHINE_COMMAND_MODE.NEVER,
  keepAwake: KEEP_AWAKE.PLUGGED_IN,
  agentEnter: AGENT_ENTER.QUEUE,
  computerUse: false,
  computerUseApps: '["com.apple.iphonesimulator"]',
  commitAuthor: COMMIT_AUTHOR.APP,
  agentPermissionMode: AGENT_PERMISSION_MODE.ASK,
  workingStyle: WORKING_STYLE.BALANCED,
  setupFinished: true,
  setupPlace: '{"audience":"team","at":2,"team":"workspace-ada"}',
  soundWhen: SOUND_WHEN.BACKGROUND,
  completionSound: COMPLETION_SOUND.QUACK,
  askSound: COMPLETION_SOUND.QUESTION,
  voice: LIVE_VOICE.ASH,
  turnNotifications: true,
  onboardingSurvey: '{"referral":"other","referralOther":"A meetup","role":"founder"}',
  introsSeen: '["inbox"]',
  tipsSeen: '["sample-tip"]',
  githubWakesOff: '["comment"]',
  newAgentServersOff: '["posthog"]',
  workspaceOrder: '["workspace-b","workspace-a"]',
  usageInSidebar: false,
  usageDisplayMode: USAGE_DISPLAY_MODE.REMAINING,
  pinnedUsageWindows: "[]",
  usageProviderOrder: '["openai","anthropic"]',
  inbox: false,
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
  pullRequestOpen: PULL_REQUEST_OPEN.GITHUB,
  openNewTask: false,
  usageData: false,
  developerMode: true,
} satisfies { [Field in AppSettingField]: NonNullable<AppSettingValue<Field>> };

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

test("mode, working style and voice stay with the workspace they were chosen in, and the first switch keeps what the file held", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);
  await store.setAccount(TEST_ACCOUNT);
  await store.set("agentPermissionMode", AGENT_PERMISSION_MODE.ASK);
  await store.set("theme", THEME.DARK);
  await store.setAccountPreferencesSyncBaseline(
    TEST_ACCOUNT.email,
    await store.accountPreferences(),
  );

  expect(await store.showWorkspace(TEST_ACCOUNT.email, "workspace-a")).toEqual(
    expect.objectContaining({ moved: true, changed: [] }),
  );
  expect(await store.get("agentPermissionMode")).toBe(AGENT_PERMISSION_MODE.ASK);
  await store.set("workingStyle", WORKING_STYLE.BALANCED);

  const toB = await store.showWorkspace(TEST_ACCOUNT.email, "workspace-b");
  expect(toB.changed).toEqual(["agentPermissionMode", "workingStyle"]);
  expect(await store.get("agentPermissionMode")).toBeUndefined();
  expect(await store.get("workingStyle")).toBeUndefined();
  expect(await store.get("theme")).toBe(THEME.DARK);
  expect(await store.accountPreferencesSyncBaseline(TEST_ACCOUNT.email)).not.toHaveProperty(
    "agentPermissionMode",
  );
  await store.set("voice", LIVE_VOICE.ASH);

  const reopened = storeIn(directory);
  expect(await reopened.shownWorkspace()).toBe("workspace-b");
  await reopened.showWorkspace(TEST_ACCOUNT.email, "workspace-a");
  expect(await reopened.get("agentPermissionMode")).toBe(AGENT_PERMISSION_MODE.ASK);
  expect(await reopened.get("workingStyle")).toBe(WORKING_STYLE.BALANCED);
  expect(await reopened.get("voice")).toBeUndefined();

  await reopened.showWorkspace(TEST_ACCOUNT.email, "workspace-b");
  expect(await reopened.get("voice")).toBe(LIVE_VOICE.ASH);
  expect((await reopened.showWorkspace(TEST_ACCOUNT.email, "workspace-b")).moved).toBe(false);
});

test("Developer mode turned on before it followed the account stays on at the first sync, and then follows the account", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const store = storeIn(directory);
  await store.setAccount(TEST_ACCOUNT);
  await store.set("developerMode", true);
  await store.setAccountPreferencesSyncBaseline(TEST_ACCOUNT.email, {});

  const held = JSON.parse(await readSettingsFile(directory));
  held.accountPreferencesSync.fields = held.accountPreferencesSync.fields.filter(
    (field: string) => field !== "developerMode",
  );
  await fs.writeFile(path.join(directory, SETTINGS_FILE_NAME), JSON.stringify(held));

  const updated = storeIn(directory);

  const follow = async (remote: AccountPreferences) => {
    const preferences = await updated.accountPreferencesSyncBaseline(TEST_ACCOUNT.email);
    assert(preferences !== undefined);

    return updated.applyAccountPreferences(
      snapshotAccountPreferences(remote, await updated.accountPreferences()),
      { accountEmail: TEST_ACCOUNT.email, preferences },
    );
  };

  await follow({});
  expect(await updated.get("developerMode")).toBe(true);

  await follow({ developerMode: false });
  expect(await updated.get("developerMode")).toBe(false);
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
  assert.equal(stats.mode & 0o777, 0o600);
  assert.equal(contents.includes(TEST_ACCOUNT.accessToken), false);
  assert.equal(contents.includes(TEST_ACCOUNT.refreshToken), false);
  const settings = JSON.stringify(await reopened.snapshot());
  assert.equal(settings.includes(TEST_ACCOUNT.accessToken), false);
  assert.equal(settings.includes(TEST_ACCOUNT.refreshToken), false);
});

test("a read that was opening one account's tokens answers with the account kept meanwhile", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);
  const another = { ...TEST_ACCOUNT, accessToken: "another-token", email: "another@example.com" };
  const asked = Promise.withResolvers<void>();
  const opens = Promise.withResolvers<void>();
  const cipher = testCipher();
  let reads = 0;

  const store = storeIn(directory, {
    cipher: {
      ...cipher,
      decrypt: (sealed) => {
        reads += 1;

        if (reads > 1) return cipher.decrypt(sealed);
        asked.resolve();

        return Effect.andThen(
          Effect.promise(() => opens.promise),
          cipher.decrypt(sealed),
        );
      },
    },
  });

  const read = store.readAccount();
  await asked.promise;
  await store.setAccount(another);
  opens.resolve();

  assert.deepEqual(await read, another);
});

test("a sign-out while the tokens were opening stands once they open", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);
  const asked = Promise.withResolvers<void>();
  const opens = Promise.withResolvers<void>();
  const cipher = testCipher();

  const store = storeIn(directory, {
    cipher: {
      ...cipher,
      decrypt: (sealed) => {
        asked.resolve();

        return Effect.andThen(
          Effect.promise(() => opens.promise),
          cipher.decrypt(sealed),
        );
      },
    },
  });

  const read = store.readAccount();
  await asked.promise;
  await store.clearAccount();
  opens.resolve();

  assert.equal(await read, undefined);
  assert.equal(await storeIn(directory).readAccount(), undefined);
});

test("tokens that could not be opened stay in the file for the next launch", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  await storeIn(directory).setAccount(TEST_ACCOUNT);
  const kept = await readSettingsFile(directory);

  const refused = storeIn(directory, {
    cipher: {
      ...testCipher(),
      decrypt: () => Effect.fail(new EncryptedStorageUnavailable()),
    },
  });

  assert.equal(await refused.readAccount(), undefined);
  assert.equal(await readSettingsFile(directory), kept);
  assert.deepEqual(await storeIn(directory).readAccount(), TEST_ACCOUNT);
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

  const opensNothing: SecretCipher = {
    ...testCipher(),
    decrypt: () => Effect.fail(new EncryptedStorageUnavailable()),
  };

  assert.deepEqual(
    await storeIn(directory, { tokenVault: vault, cipher: opensNothing }).readAccount(),
    TEST_ACCOUNT,
  );
});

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

      const vault: TokenVault = {
        ...kept,
        write: (tokens) =>
          failing.writes ? Effect.fail(new EncryptedStorageUnavailable()) : kept.write(tokens),
      };

      const store = storeWithFailingWrites(directory, failing, vault);
      yield* store.setAccount(TEST_ACCOUNT);

      const renewed = {
        ...TEST_ACCOUNT,
        name: "Renewed Name",
        accessToken: "renewed-access",
        refreshToken: "renewed-refresh",
      } as const satisfies StoredAccount;

      failing.writes = true;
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

test("tokens another process rotated in the vault are read again once the vault says so, so the rotated-away pair is never presented", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const kept = memoryVault();
  const listeners: Array<() => void> = [];

  const vault: TokenVault = {
    ...kept,
    changedElsewhere: (heard) => {
      listeners.push(heard);

      return () => undefined;
    },
  };

  const store = storeIn(directory, { tokenVault: vault });
  await store.setAccount(TEST_ACCOUNT);
  assert.deepEqual(await store.readAccount(), TEST_ACCOUNT);

  await Effect.runPromise(
    kept.write(
      JSON.stringify({
        accessToken: "rotated-access",
        refreshToken: "rotated-refresh",
        accountEmail: TEST_ACCOUNT.email,
      }),
    ),
  );

  for (const heard of listeners) heard();

  assert.deepEqual(await store.readAccount(), {
    ...TEST_ACCOUNT,
    accessToken: "rotated-access",
    refreshToken: "rotated-refresh",
  });
});

test("tokens a failed sign-out or an uninstall left in the vault are cleared by the next read that finds no one signed in", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const vault = memoryVault();
  await Effect.runPromise(vault.write("left behind"));

  assert.equal(await storeIn(directory, { tokenVault: vault }).readAccount(), undefined);
  assert.equal(vault.held(), undefined);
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

it.effect("two stores on one file, as two browser tabs are, each keep the other's change", () =>
  Effect.gen(function* () {
    const directory = yield* temporaryDirectoryScoped("settings-tabs-");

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

    yield* first.set("theme", THEME.DARK);
    yield* second.set("zoom", 150);

    const reopened = (yield* tab().snapshot()).stored;
    assert.equal(reopened.theme, THEME.DARK);
    assert.equal(reopened.zoom, 150);
  }).pipe(Effect.provide(NodeFileSystem.layer)),
);

test("tokens this process saved are never opened again, and those it finds saved are opened once", async (t) => {
  const directory = await temporaryDirectory(t, "settings-");
  const sealed = testCipher();
  const opened: string[] = [];

  const launch = () =>
    storeIn(directory, {
      cipher: {
        ...sealed,
        decrypt: (cipherText) =>
          Effect.tap(sealed.decrypt(cipherText), (plain) =>
            Effect.sync(() => {
              opened.push(plain);
            }),
          ),
      },
    });

  const store = launch();

  const other = { ...TEST_ACCOUNT, id: "other", email: "other@example.com", accessToken: "other" };
  await store.setAccount(TEST_ACCOUNT);
  assert.deepEqual(await store.readAccount(), TEST_ACCOUNT);
  assert.deepEqual(await store.readAccount(), TEST_ACCOUNT);
  assert.equal(opened.length, 0);

  await store.setAccount(other);
  assert.deepEqual(await store.readAccount(), other);
  assert.equal(opened.length, 0);

  await store.clearAccount();
  assert.equal(await store.readAccount(), undefined);
  await store.setAccount(TEST_ACCOUNT);
  assert.deepEqual(await store.readAccount(), TEST_ACCOUNT);
  assert.equal(opened.length, 0);

  const next = launch();
  assert.deepEqual(await next.readAccount(), TEST_ACCOUNT);
  assert.deepEqual(await next.readAccount(), TEST_ACCOUNT);
  assert.equal(opened.length, 1);
});
