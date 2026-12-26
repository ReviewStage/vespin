import assert from "node:assert/strict";
import { Database } from "@repo/database/core/query";
import {
  parseKeyRing,
  sealProviderKey,
  sealWorkspaceProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  saveProviderKey,
  saveWorkspaceProviderKey,
} from "@repo/database/models/provider-key-store";
import { user } from "@repo/database/schemas/auth";
import {
  openHostedStoreTestDatabase,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_CREDENTIAL_SOURCE, AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  type ModelApiProvider,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Redacted, Result } from "effect";
import { afterAll, test } from "vitest";
import {
  agentApiKeyOf,
  apiKeyLookupOf,
  isOpened,
  KEY_REACH,
  keyEnvironmentOn,
  ownApiKeyOf,
} from "../../accounts/own-api-key.js";
import { USER_ROLE } from "../../admin/admin-access.js";
import type { SandboxedAgent } from "../machine/in-sandbox.js";
import { ownKeyOf } from "./account-keys.js";

const database = await openHostedStoreTestDatabase();

afterAll(() => database.close());

const RING = {
  HELD: `1:${Buffer.alloc(32, 1).toString("base64")}`,
  OTHER: `1:${Buffer.alloc(32, 8).toString("base64")}`,
} as const;

const ACCOUNT_KEY = {
  ANTHROPIC: "sk-ant-account-own-key-1111",
  OPENAI: "sk-proj-account-own-key-1111",
} as const;

const WORKSPACE_KEY = {
  ALPHA: "sk-ant-workspace-alpha-key-2222",
  BETA: "sk-ant-workspace-beta-key-3333",
} as const;

interface Account {
  readonly userId: string;
  readonly workspaceId: string;
}

async function accountWithKeys(
  saved: Partial<Record<ProviderKeyProvider, string>>,
  role: string = USER_ROLE.USER,
): Promise<Account> {
  const userId = await database.createUser();
  const workspaceId = await database.run(openWorkspace(userId));
  await database.run(
    Database.use((db) => db.update(user).set({ role }).where(eq(user.id, userId))),
  );
  const ring = parseKeyRing(Redacted.make(RING.HELD));

  if (Result.isFailure(ring)) return assert.fail("not a ring");

  for (const [named, key] of Object.entries(saved)) {
    // SAFETY: the entries are the record's own, keyed by the providers above.
    const providerId = named as ProviderKeyProvider;

    const sealed = sealProviderKey(
      ring.success,
      { userId, provider: providerId, kind: PROVIDER_KEY_KIND.API_KEY },
      Redacted.make(key),
    );

    await database.run(
      saveProviderKey({
        userId,
        workspaceId,
        provider: providerId,
        kind: PROVIDER_KEY_KIND.API_KEY,
        sealed,
        hint: "sk-…test",
        fastAccess: null,
        now: new Date(0),
      }),
    );
  }

  return { userId, workspaceId };
}

async function ownKey(
  { userId, workspaceId }: Account,
  preferred: ModelApiProvider,
  ring: string | null = RING.HELD,
  standIns: Partial<Record<ProviderKeyProvider, string>> = {},
  on: SandboxedAgent = { machine: AGENT_MACHINE.VERCEL },
) {
  const previewApiKeys = Object.fromEntries(
    Object.entries(standIns).map(([provider, key]) => [provider, Redacted.make(key)]),
  );

  const own = await database.run(
    ownKeyOf(
      userId,
      workspaceId,
      preferred,
      keyEnvironmentOn(on, {
        providerKeyEncryptionKeys: ring === null ? undefined : Redacted.make(ring),
        previewApiKeys,
      }),
    ),
  );

  return own === undefined ? undefined : { provider: own.provider, key: Redacted.value(own.key) };
}

async function accountWithSetupToken(): Promise<Account> {
  const userId = await database.createUser();
  const workspaceId = await database.run(openWorkspace(userId));
  const ring = parseKeyRing(Redacted.make(RING.HELD));

  if (Result.isFailure(ring)) return assert.fail("not a ring");

  const owner = {
    userId,
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  };

  const token = "sk-ant-oat01-account-setup-token-1111";
  await database.run(
    saveProviderKey({
      userId,
      workspaceId,
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(ring.success, owner, Redacted.make(token)),
      hint: "sk-ant-…1111",
      fastAccess: null,
      now: new Date(0),
    }),
  );

  return { userId, workspaceId };
}

test("a call beside an account's agents, such as chapters or a replay's summary, spends the account's own key for the provider it prefers, the other provider's where it saved only that, and nothing where it saved none, holds only a Claude setup-token, or none opens, never Vespin's", async () => {
  const both = await accountWithKeys({
    [PROVIDER_KEY_PROVIDER.ANTHROPIC]: ACCOUNT_KEY.ANTHROPIC,
    [PROVIDER_KEY_PROVIDER.OPENAI]: ACCOUNT_KEY.OPENAI,
  });

  const openAiOnly = await accountWithKeys({
    [PROVIDER_KEY_PROVIDER.OPENAI]: ACCOUNT_KEY.OPENAI,
  });

  const none = await accountWithKeys({});
  const setupTokenOnly = await accountWithSetupToken();

  assert.deepEqual(await ownKey(both, PROVIDER_KEY_PROVIDER.OPENAI), {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    key: ACCOUNT_KEY.OPENAI,
  });
  assert.deepEqual(await ownKey(both, PROVIDER_KEY_PROVIDER.ANTHROPIC), {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    key: ACCOUNT_KEY.ANTHROPIC,
  });
  assert.deepEqual(await ownKey(openAiOnly, PROVIDER_KEY_PROVIDER.ANTHROPIC), {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    key: ACCOUNT_KEY.OPENAI,
  });
  assert.equal(await ownKey(none, PROVIDER_KEY_PROVIDER.ANTHROPIC), undefined);
  assert.equal(await ownKey(setupTokenOnly, PROVIDER_KEY_PROVIDER.ANTHROPIC), undefined);
  assert.equal(await ownKey(both, PROVIDER_KEY_PROVIDER.ANTHROPIC, RING.OTHER), undefined);
  assert.equal(await ownKey(both, PROVIDER_KEY_PROVIDER.ANTHROPIC, null), undefined);
});

test("a Preview's stand-in key reaches an admin's cloud agent ahead of any key of its own, and never one on the member's Mac, in a host VM or a folder", async () => {
  const admin = await accountWithKeys({}, USER_ROLE.ADMIN);

  const keyed = await accountWithKeys(
    { [PROVIDER_KEY_PROVIDER.ANTHROPIC]: ACCOUNT_KEY.ANTHROPIC },
    USER_ROLE.ADMIN,
  );

  const standIns = { [PROVIDER_KEY_PROVIDER.ANTHROPIC]: "sk-ant-preview-stand-in-1111" };

  const onMac = (sandboxProvider: SandboxedAgent["sandboxProvider"]) =>
    ownKey(admin, PROVIDER_KEY_PROVIDER.ANTHROPIC, RING.HELD, standIns, {
      machine: AGENT_MACHINE.DEVICE,
      sandboxProvider,
    });

  assert.deepEqual(await ownKey(admin, PROVIDER_KEY_PROVIDER.ANTHROPIC, RING.HELD, standIns), {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    key: "sk-ant-preview-stand-in-1111",
  });

  const ahead = await database.run(
    ownApiKeyOf(keyed.userId, keyed.workspaceId, PROVIDER_KEY_PROVIDER.ANTHROPIC, {
      providerKeyEncryptionKeys: Redacted.make(RING.HELD),
      previewApiKeys: {
        [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make("sk-ant-preview-stand-in-1111"),
      },
    }),
  );

  assert.ok(Redacted.isRedacted(ahead));
  assert.equal(Redacted.value(ahead), "sk-ant-preview-stand-in-1111");
  assert.equal(await onMac(SANDBOX_PROVIDER.HOST), undefined);
  assert.equal(await onMac(null), undefined);
});

test("a call straight to a provider, such as dictation, a chapter, or a replay's summary, never spends a key saved for a gateway, and takes the account's plain key past it", async () => {
  const userId = await database.createUser();
  const workspaceId = await database.run(openWorkspace(userId));
  const ring = parseKeyRing(Redacted.make(RING.HELD));

  if (Result.isFailure(ring)) return assert.fail("not a ring");

  const saved = [
    [PROVIDER_KEY_PROVIDER.ANTHROPIC, "gateway-token-anthropic", { baseUrl: "https://gw.test" }],
    [PROVIDER_KEY_PROVIDER.ANTHROPIC, ACCOUNT_KEY.ANTHROPIC, { add: true }],
    [PROVIDER_KEY_PROVIDER.OPENAI, "gateway-token-openai", { baseUrl: "https://gw.test/v1" }],
  ] as const;

  for (const [provider, key, placement] of saved) {
    const owner = { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY };

    await database.run(
      saveProviderKey({
        userId,
        workspaceId,
        provider,
        kind: owner.kind,
        sealed: sealProviderKey(ring.success, owner, Redacted.make(key)),
        hint: "…test",
        fastAccess: null,
        now: new Date(0),
        placement,
      }),
    );
  }

  const dictation = await database.run(
    ownApiKeyOf(userId, workspaceId, PROVIDER_KEY_PROVIDER.OPENAI, {
      providerKeyEncryptionKeys: Redacted.make(RING.HELD),
      previewApiKeys: {},
    }),
  );

  assert.equal(dictation, undefined);
  assert.deepEqual(await ownKey({ userId, workspaceId }, PROVIDER_KEY_PROVIDER.OPENAI), {
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    key: ACCOUNT_KEY.ANTHROPIC,
  });
});

test("workspace API key resolution: coding agents prefer personal keys then fall back to workspace keys; Managers stay on owner keys until switched to workspace, and a side call never spends a workspace key", async () => {
  const withPersonal = await accountWithKeys({
    [PROVIDER_KEY_PROVIDER.ANTHROPIC]: ACCOUNT_KEY.ANTHROPIC,
  });

  const withoutPersonal = await accountWithKeys({});
  const otherWorkspace = await accountWithKeys({});

  const ring = parseKeyRing(Redacted.make(RING.HELD));

  if (Result.isFailure(ring)) return assert.fail("not a ring");

  for (const [{ userId, workspaceId }, key, baseUrl] of [
    [withPersonal, WORKSPACE_KEY.ALPHA, "https://gw.alpha.test/v1"],
    [withoutPersonal, WORKSPACE_KEY.ALPHA, "https://gw.alpha.test/v1"],
    [otherWorkspace, WORKSPACE_KEY.BETA, null],
  ] as const) {
    const admin = await database.run(workspaceDb(userId, workspaceId, WORKSPACE_ROLE.ADMIN));

    await database.run(
      saveWorkspaceProviderKey(admin, {
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        sealed: sealWorkspaceProviderKey(
          ring.success,
          { organizationId: workspaceId, provider: PROVIDER_KEY_PROVIDER.ANTHROPIC },
          Redacted.make(key),
        ),
        hint: "sk-ant-…ws",
        fastAccess: null,
        now: new Date(0),
        placement: { baseUrl },
      }),
    );
  }

  const env = {
    providerKeyEncryptionKeys: Redacted.make(RING.HELD),
    previewApiKeys: {},
  };

  const coderLookup = apiKeyLookupOf({
    kind: AGENT_KIND.CODER,
    credentialSource: AGENT_CREDENTIAL_SOURCE.OWNER,
  });

  const defaultManagerLookup = apiKeyLookupOf({
    kind: AGENT_KIND.MANAGER,
    credentialSource: AGENT_CREDENTIAL_SOURCE.OWNER,
  });

  const workspaceManagerLookup = apiKeyLookupOf({
    kind: AGENT_KIND.MANAGER,
    credentialSource: AGENT_CREDENTIAL_SOURCE.WORKSPACE,
  });

  const coderPersonalWins = await database.run(
    agentApiKeyOf(
      withPersonal.userId,
      withPersonal.workspaceId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      env,
      KEY_REACH.CLOUD,
      undefined,
      coderLookup,
    ),
  );

  assert.ok(isOpened(coderPersonalWins));
  assert.equal(coderPersonalWins.baseUrl, undefined);
  assert.equal(Redacted.value(coderPersonalWins.key), ACCOUNT_KEY.ANTHROPIC);

  const coderFallbackWorkspace = await database.run(
    agentApiKeyOf(
      withoutPersonal.userId,
      withoutPersonal.workspaceId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      env,
      KEY_REACH.CLOUD,
      undefined,
      coderLookup,
    ),
  );

  assert.ok(isOpened(coderFallbackWorkspace));
  assert.equal(coderFallbackWorkspace.baseUrl, "https://gw.alpha.test/v1");
  assert.equal(Redacted.value(coderFallbackWorkspace.key), WORKSPACE_KEY.ALPHA);

  const defaultManagerNoPersonal = await database.run(
    agentApiKeyOf(
      withoutPersonal.userId,
      withoutPersonal.workspaceId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      env,
      KEY_REACH.CLOUD,
      undefined,
      defaultManagerLookup,
    ),
  );

  assert.equal(defaultManagerNoPersonal, undefined);

  const workspaceManagerUsesWorkspace = await database.run(
    agentApiKeyOf(
      withPersonal.userId,
      withPersonal.workspaceId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      env,
      KEY_REACH.CLOUD,
      undefined,
      workspaceManagerLookup,
    ),
  );

  assert.ok(isOpened(workspaceManagerUsesWorkspace));
  assert.equal(workspaceManagerUsesWorkspace.baseUrl, "https://gw.alpha.test/v1");
  assert.equal(Redacted.value(workspaceManagerUsesWorkspace.key), WORKSPACE_KEY.ALPHA);

  const otherWorkspaceIsolated = await database.run(
    agentApiKeyOf(
      otherWorkspace.userId,
      otherWorkspace.workspaceId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      env,
      KEY_REACH.CLOUD,
      undefined,
      workspaceManagerLookup,
    ),
  );

  assert.ok(isOpened(otherWorkspaceIsolated));
  assert.equal(Redacted.value(otherWorkspaceIsolated.key), WORKSPACE_KEY.BETA);

  assert.equal(await ownKey(withoutPersonal, PROVIDER_KEY_PROVIDER.ANTHROPIC), undefined);
});
