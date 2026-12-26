import assert from "node:assert/strict";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Redacted, Result } from "effect";
import { test } from "vitest";
import {
  KEY_RING_FAULT,
  type KeyRing,
  openGitHubToken,
  openProviderKey,
  openWorkspaceProviderKey,
  PROVIDER_KEY_UNREADABLE,
  parseKeyRing,
  rewrapWorkspaceProviderKey,
  type SealOwner,
  sealGitHubToken,
  sealProviderKey,
  sealWorkspaceProviderKey,
  type WorkspaceSealOwner,
} from "../provider-key-seal.js";

const KEK = {
  ONE: Buffer.alloc(32, 1).toString("base64"),
  TWO: Buffer.alloc(32, 2).toString("base64"),
  OTHER: Buffer.alloc(32, 9).toString("base64"),
} as const;

const OWNER: SealOwner = {
  userId: "user-owner",
  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  kind: PROVIDER_KEY_KIND.API_KEY,
};

const PROVIDER_KEY = Redacted.make("sk-ant-test-0000000000000000000000abcd");

function ring(value: string): KeyRing {
  const parsed = parseKeyRing(Redacted.make(value));

  if (Result.isFailure(parsed)) return assert.fail(`not a ring: ${parsed.failure}`);

  return parsed.success;
}

function opened(result: Result.Result<Redacted.Redacted<string>, string>): string {
  if (Result.isFailure(result)) return assert.fail(`did not open: ${result.failure}`);

  return Redacted.value(result.success);
}

test("a ring that is unset or names no key is empty", () => {
  for (const value of [undefined, Redacted.make(""), Redacted.make(" , ")]) {
    assert.deepEqual(parseKeyRing(value), Result.fail(KEY_RING_FAULT.EMPTY));
  }
});

test("a seal opens as the key it sealed for the owner it was made for, and holds none of it in the clear", () => {
  const one = ring(`1:${KEK.ONE}`);
  const sealed = sealProviderKey(one, OWNER, PROVIDER_KEY);

  assert.equal(opened(openProviderKey(one, OWNER, sealed)), Redacted.value(PROVIDER_KEY));
  assert.equal(sealed.keyVersion, 1);
  const stored = JSON.stringify(sealed);
  assert.ok(!stored.includes(Redacted.value(PROVIDER_KEY)));
  assert.ok(!stored.includes(Buffer.from(Redacted.value(PROVIDER_KEY)).toString("base64")));
});

test("a seal moved onto another account's row or another provider's fails closed as unreadable", () => {
  const one = ring(`1:${KEK.ONE}`);
  const sealed = sealProviderKey(one, OWNER, PROVIDER_KEY);

  assert.deepEqual(
    openProviderKey(one, { ...OWNER, userId: "user-other" }, sealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(
    openProviderKey(one, { ...OWNER, provider: PROVIDER_KEY_PROVIDER.OPENAI }, sealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
});

test("an API key's seal never opens as a setup-token's, nor a setup-token's as an API key's", () => {
  const one = ring(`1:${KEK.ONE}`);
  const tokenOwner: SealOwner = { ...OWNER, kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN };
  const keySealed = sealProviderKey(one, OWNER, PROVIDER_KEY);
  const tokenSealed = sealProviderKey(one, tokenOwner, PROVIDER_KEY);

  assert.equal(opened(openProviderKey(one, tokenOwner, tokenSealed)), Redacted.value(PROVIDER_KEY));
  assert.deepEqual(
    openProviderKey(one, tokenOwner, keySealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(openProviderKey(one, OWNER, tokenSealed), Result.fail(PROVIDER_KEY_UNREADABLE));
});

test("a GitHub token's seal opens for its member alone, and no provider key's seal opens as one", () => {
  const one = ring(`1:${KEK.ONE}`);
  const token = Redacted.make(`ghp_${"0".repeat(32)}abcd`);
  const sealed = sealGitHubToken(one, OWNER.userId, token);
  const providerSealed = sealProviderKey(one, OWNER, token);

  assert.equal(opened(openGitHubToken(one, OWNER.userId, sealed)), Redacted.value(token));
  assert.deepEqual(
    openGitHubToken(one, "user-other", sealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(
    openGitHubToken(one, OWNER.userId, {
      keyVersion: providerSealed.keyVersion,
      sealedDataKey: providerSealed.sealedDataKey,
      sealedToken: providerSealed.sealedKey,
    }),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
});

test("a workspace key's seal opens for its workspace and provider alone, rewraps cleanly, and never crosses with an account seal", () => {
  const one = ring(`1:${KEK.ONE}`);
  const two = ring(`2:${KEK.TWO},1:${KEK.ONE}`);

  const workspaceOwner: WorkspaceSealOwner = {
    organizationId: "org-alpha",
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
  };

  const sealed = sealWorkspaceProviderKey(one, workspaceOwner, PROVIDER_KEY);
  const accountSealed = sealProviderKey(one, OWNER, PROVIDER_KEY);

  assert.equal(
    opened(openWorkspaceProviderKey(one, workspaceOwner, sealed)),
    Redacted.value(PROVIDER_KEY),
  );
  assert.deepEqual(
    openWorkspaceProviderKey(one, { ...workspaceOwner, organizationId: "org-beta" }, sealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(
    openWorkspaceProviderKey(
      one,
      { ...workspaceOwner, provider: PROVIDER_KEY_PROVIDER.OPENAI },
      sealed,
    ),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(
    openWorkspaceProviderKey(one, workspaceOwner, accountSealed),
    Result.fail(PROVIDER_KEY_UNREADABLE),
  );
  assert.deepEqual(openProviderKey(one, OWNER, sealed), Result.fail(PROVIDER_KEY_UNREADABLE));

  const rewrapped = rewrapWorkspaceProviderKey(two, workspaceOwner, sealed);

  if (Result.isFailure(rewrapped)) {
    return assert.fail(`did not rewrap: ${rewrapped.failure}`);
  }

  assert.equal(rewrapped.success.keyVersion, 2);
  assert.equal(
    opened(openWorkspaceProviderKey(ring(`2:${KEK.TWO}`), workspaceOwner, rewrapped.success)),
    Redacted.value(PROVIDER_KEY),
  );
});
