import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  PROVIDER_KEY_KIND,
  type ProviderKeyKind,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { Redacted, Result, Schema } from "effect";

export const PROVIDER_KEY_ENCRYPTION_ENVIRONMENT = {
  KEYS: "PROVIDER_KEY_ENCRYPTION_KEYS",
} as const;

const SEAL = {
  ALGORITHM: "aes-256-gcm",
  KEY_BYTES: 32,
  NONCE_BYTES: 12,
  TAG_BYTES: 16,
} as const;

const SEAL_PURPOSE = {
  PROVIDER_KEY: { DATA_KEY: "luke/provider-key/data-key", SECRET: "luke/provider-key/key" },
  WORKSPACE_PROVIDER_KEY: {
    DATA_KEY: "luke/workspace-provider-key/data-key",
    SECRET: "luke/workspace-provider-key/key",
  },
  GITHUB_TOKEN: { DATA_KEY: "luke/github-token/data-key", SECRET: "luke/github-token/token" },
  MAC_LAUNCH: { DATA_KEY: "luke/mac-launch/data-key", SECRET: "luke/mac-launch/secrets" },
  CHATGPT_DEVICE_LOGIN: {
    DATA_KEY: "luke/chatgpt-device-login/data-key",
    SECRET: "luke/chatgpt-device-login/codes",
  },
  WORKSPACE_ENVIRONMENT: {
    DATA_KEY: "luke/workspace-environment/data-key",
    SECRET: "luke/workspace-environment/value",
  },
  AGENT_ENVIRONMENT: {
    DATA_KEY: "luke/agent-environment/data-key",
    SECRET: "luke/agent-environment/value",
  },
  SLACK_BOT_TOKEN: {
    DATA_KEY: "luke/slack-bot-token/data-key",
    SECRET: "luke/slack-bot-token/token",
  },
  CUSTOM_MCP_SERVER: {
    DATA_KEY: "luke/custom-mcp-server/data-key",
    SECRET: "luke/custom-mcp-server/credential",
  },
  SLACK_MANAGER_CLIENT_SECRET: {
    DATA_KEY: "luke/slack-manager-client-secret/data-key",
    SECRET: "luke/slack-manager-client-secret/secret",
  },
  SLACK_MANAGER_SIGNING_SECRET: {
    DATA_KEY: "luke/slack-manager-signing-secret/data-key",
    SECRET: "luke/slack-manager-signing-secret/secret",
  },
  SLACK_MANAGER_BOT_TOKEN: {
    DATA_KEY: "luke/slack-manager-bot-token/data-key",
    SECRET: "luke/slack-manager-bot-token/token",
  },
  SLACK_CONFIG_ACCESS_TOKEN: {
    DATA_KEY: "luke/slack-config-access-token/data-key",
    SECRET: "luke/slack-config-access-token/token",
  },
  SLACK_CONFIG_REFRESH_TOKEN: {
    DATA_KEY: "luke/slack-config-refresh-token/data-key",
    SECRET: "luke/slack-config-refresh-token/token",
  },
  SLACK_MEMBER_TOKEN: {
    DATA_KEY: "luke/slack-member-token/data-key",
    SECRET: "luke/slack-member-token/token",
  },
  SANDBOX_REQUEST_ARGS: {
    DATA_KEY: "luke/sandbox-request/args-data-key",
    SECRET: "luke/sandbox-request/args",
  },
  SANDBOX_REQUEST_OUTCOME: {
    DATA_KEY: "luke/sandbox-request/outcome-data-key",
    SECRET: "luke/sandbox-request/outcome",
  },
  CONNECT_TOKEN: { DATA_KEY: "luke/connect-token/data-key", SECRET: "luke/connect-token/token" },
} as const;

export type SealPurposeName = keyof typeof SEAL_PURPOSE;

type SealPurpose = (typeof SEAL_PURPOSE)[keyof typeof SEAL_PURPOSE];

const KEY_ENTRY = /^(\d{1,6}):([A-Za-z0-9+/]{43}=)$/u;

export const KEY_RING_FAULT = {
  EMPTY: "it names no key",
  MALFORMED: "an entry is not <version>:<base64 of 32 bytes>",
  DUPLICATE: "a version is named twice",
} as const;

export type KeyRingFault = (typeof KEY_RING_FAULT)[keyof typeof KEY_RING_FAULT];

export interface KeyRing {
  readonly current: number;
  readonly keys: ReadonlyMap<number, Redacted.Redacted<Uint8Array>>;
}

export interface SealedProviderKey {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
  readonly sealedKey: string;
}

export interface SealedGitHubToken {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
  readonly sealedToken: string;
}

export interface SealedWorkspaceVariable {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
  readonly sealedValue: string;
}

export interface SealedCustomMcpCredential {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
  readonly sealedCredential: string;
}

export interface CustomMcpCredentialOwner {
  readonly userId: string;
  readonly serverId: string;
}

export interface WorkspaceVariableOwner {
  readonly organizationId: string;
  readonly name: string;
}

export interface AgentVariableOwner {
  readonly organizationId: string;
  readonly agentId: string;
  readonly name: string;
}

export interface SealedSlackBotToken {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
  readonly sealedToken: string;
}

export interface SlackBotTokenOwner {
  readonly organizationId: string;
  readonly teamId: string;
}

export interface SlackManagerAppOwner {
  readonly organizationId: string;
  readonly agentId: string;
  readonly appId: string;
}

export const SLACK_MANAGER_SECRET = {
  CLIENT_SECRET: "client_secret",
  SIGNING_SECRET: "signing_secret",
  BOT_TOKEN: "bot_token",
} as const;

export type SlackManagerSecret = (typeof SLACK_MANAGER_SECRET)[keyof typeof SLACK_MANAGER_SECRET];

export interface SlackConfigTokenOwner {
  readonly organizationId: string;
  readonly userId: string;
  readonly teamId: string;
}

export interface SlackMemberTokenOwner {
  readonly organizationId: string;
  readonly userId: string;
  readonly teamId: string;
}

export const SLACK_CONFIG_TOKEN = {
  ACCESS: "access_token",
  REFRESH: "refresh_token",
} as const;

export type SlackConfigTokenKind = (typeof SLACK_CONFIG_TOKEN)[keyof typeof SLACK_CONFIG_TOKEN];

const SealedColumnSchema = Schema.Struct({
  keyVersion: Schema.Number,
  sealedDataKey: Schema.String,
  sealed: Schema.String,
});

const encodeSealedColumn = Schema.encodeSync(Schema.fromJsonString(SealedColumnSchema));

const decodeSealedColumn = Schema.decodeUnknownResult(Schema.fromJsonString(SealedColumnSchema));

export interface MacLaunchOwner {
  readonly userId: string;
  readonly agentId: string;
}

export interface SandboxRequestOwner {
  readonly userId: string;
  readonly deviceId: string;
  readonly requestId: string;
}

export interface ConnectTokenOwner {
  readonly connector: string;
  readonly subject: string;
}

export interface DeviceLoginOwner {
  readonly userId: string;
  readonly loginId: string;
}

export interface SealOwner {
  readonly userId: string;
  readonly provider: ProviderKeyProvider;
  readonly kind: ProviderKeyKind;
}

export interface WorkspaceSealOwner {
  readonly organizationId: string;
  readonly provider: ProviderKeyProvider;
}

export const PROVIDER_KEY_UNREADABLE = "unreadable";

export type ProviderKeyUnreadable = typeof PROVIDER_KEY_UNREADABLE;

export interface WrappedDataKey {
  readonly keyVersion: number;
  readonly sealedDataKey: string;
}

type SealNames = readonly string[];

const SLACK_MANAGER_PURPOSE = {
  [SLACK_MANAGER_SECRET.CLIENT_SECRET]: SEAL_PURPOSE.SLACK_MANAGER_CLIENT_SECRET,
  [SLACK_MANAGER_SECRET.SIGNING_SECRET]: SEAL_PURPOSE.SLACK_MANAGER_SIGNING_SECRET,
  [SLACK_MANAGER_SECRET.BOT_TOKEN]: SEAL_PURPOSE.SLACK_MANAGER_BOT_TOKEN,
} as const;

const SLACK_CONFIG_PURPOSE = {
  [SLACK_CONFIG_TOKEN.ACCESS]: SEAL_PURPOSE.SLACK_CONFIG_ACCESS_TOKEN,
  [SLACK_CONFIG_TOKEN.REFRESH]: SEAL_PURPOSE.SLACK_CONFIG_REFRESH_TOKEN,
} as const;

function additionalData(purpose: string, names: SealNames, version?: number): Buffer {
  const named = version === undefined ? [purpose, ...names] : [purpose, ...names, version];

  return Buffer.from(JSON.stringify(named), "utf8");
}

function sealBytes(key: Uint8Array, plaintext: Uint8Array, aad: Buffer): string {
  const nonce = randomBytes(SEAL.NONCE_BYTES);
  const cipher = createCipheriv(SEAL.ALGORITHM, key, nonce);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  return Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64");
}

function openBytes(key: Uint8Array, sealed: string, aad: Buffer): Buffer | undefined {
  const bytes = Buffer.from(sealed, "base64");

  if (bytes.length < SEAL.NONCE_BYTES + SEAL.TAG_BYTES) return undefined;
  const nonce = bytes.subarray(0, SEAL.NONCE_BYTES);
  const tag = bytes.subarray(bytes.length - SEAL.TAG_BYTES);
  const body = bytes.subarray(SEAL.NONCE_BYTES, bytes.length - SEAL.TAG_BYTES);

  try {
    const decipher = createDecipheriv(SEAL.ALGORITHM, key, nonce);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    return undefined;
  }
}

function openDataKey(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  wrapped: WrappedDataKey,
): Buffer | undefined {
  const wrapping = ring.keys.get(wrapped.keyVersion);

  if (wrapping === undefined) return undefined;
  const aad = additionalData(purpose.DATA_KEY, names, wrapped.keyVersion);
  const dataKey = openBytes(Redacted.value(wrapping), wrapped.sealedDataKey, aad);

  return dataKey?.length === SEAL.KEY_BYTES ? dataKey : undefined;
}

function wrapDataKey(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  dataKey: Uint8Array,
): WrappedDataKey {
  const wrapping = ring.keys.get(ring.current);

  if (wrapping === undefined)
    throw new Error("The key ring names a current version it does not hold.");
  const aad = additionalData(purpose.DATA_KEY, names, ring.current);

  return {
    keyVersion: ring.current,
    sealedDataKey: sealBytes(Redacted.value(wrapping), dataKey, aad),
  };
}

function sealSecret(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  secret: Redacted.Redacted<string>,
): WrappedDataKey & { readonly sealed: string } {
  const dataKey = randomBytes(SEAL.KEY_BYTES);

  const sealed = sealBytes(
    dataKey,
    Buffer.from(Redacted.value(secret), "utf8"),
    additionalData(purpose.SECRET, names),
  );

  const wrapped = wrapDataKey(ring, purpose, names, dataKey);
  dataKey.fill(0);

  return { ...wrapped, sealed };
}

function openSecret(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  wrapped: WrappedDataKey,
  sealed: string,
): Redacted.Redacted<string> | undefined {
  const dataKey = openDataKey(ring, purpose, names, wrapped);

  if (dataKey === undefined) return undefined;
  const opened = openBytes(dataKey, sealed, additionalData(purpose.SECRET, names));
  dataKey.fill(0);

  if (opened === undefined) return undefined;
  const secret = Redacted.make(opened.toString("utf8"));
  opened.fill(0);

  return secret;
}

function rewrapSecret(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  wrapped: WrappedDataKey,
): WrappedDataKey | undefined {
  const dataKey = openDataKey(ring, purpose, names, wrapped);

  if (dataKey === undefined) return undefined;
  const rewrapped = wrapDataKey(ring, purpose, names, dataKey);
  dataKey.fill(0);

  return rewrapped;
}

function providerNames(owner: SealOwner): SealNames {
  return owner.kind === PROVIDER_KEY_KIND.API_KEY
    ? [owner.userId, owner.provider]
    : [owner.userId, owner.provider, owner.kind];
}

export function parseKeyRing(
  value: Redacted.Redacted | undefined,
): Result.Result<KeyRing, KeyRingFault> {
  if (value === undefined) return Result.fail(KEY_RING_FAULT.EMPTY);

  const entries = Redacted.value(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

  if (entries.length === 0) return Result.fail(KEY_RING_FAULT.EMPTY);
  const keys = new Map<number, Redacted.Redacted<Uint8Array>>();
  let current: number | undefined;

  for (const entry of entries) {
    const matched = KEY_ENTRY.exec(entry);

    if (matched === null) return Result.fail(KEY_RING_FAULT.MALFORMED);
    const version = Number(matched[1]);
    const key = Buffer.from(matched[2] ?? "", "base64");

    if (version < 1 || key.length !== SEAL.KEY_BYTES) return Result.fail(KEY_RING_FAULT.MALFORMED);

    if (keys.has(version)) return Result.fail(KEY_RING_FAULT.DUPLICATE);
    keys.set(version, Redacted.make(new Uint8Array(key)));
    current ??= version;
  }

  if (current === undefined) return Result.fail(KEY_RING_FAULT.EMPTY);

  return Result.succeed({ current, keys });
}

export function sealProviderKey(
  ring: KeyRing,
  owner: SealOwner,
  key: Redacted.Redacted<string>,
): SealedProviderKey {
  const { sealed, ...wrapped } = sealSecret(
    ring,
    SEAL_PURPOSE.PROVIDER_KEY,
    providerNames(owner),
    key,
  );

  return { ...wrapped, sealedKey: sealed };
}

export function openProviderKey(
  ring: KeyRing,
  owner: SealOwner,
  sealed: SealedProviderKey,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const key = openSecret(
    ring,
    SEAL_PURPOSE.PROVIDER_KEY,
    providerNames(owner),
    sealed,
    sealed.sealedKey,
  );

  return key === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(key);
}

export function rewrapProviderKey(
  ring: KeyRing,
  owner: SealOwner,
  sealed: SealedProviderKey,
): Result.Result<SealedProviderKey, ProviderKeyUnreadable> {
  const wrapped = rewrapSecret(ring, SEAL_PURPOSE.PROVIDER_KEY, providerNames(owner), sealed);

  return wrapped === undefined
    ? Result.fail(PROVIDER_KEY_UNREADABLE)
    : Result.succeed({ ...wrapped, sealedKey: sealed.sealedKey });
}

function workspaceProviderNames(owner: WorkspaceSealOwner): SealNames {
  return [owner.organizationId, owner.provider];
}

export function sealWorkspaceProviderKey(
  ring: KeyRing,
  owner: WorkspaceSealOwner,
  key: Redacted.Redacted<string>,
): SealedProviderKey {
  const { sealed, ...wrapped } = sealSecret(
    ring,
    SEAL_PURPOSE.WORKSPACE_PROVIDER_KEY,
    workspaceProviderNames(owner),
    key,
  );

  return { ...wrapped, sealedKey: sealed };
}

export function openWorkspaceProviderKey(
  ring: KeyRing,
  owner: WorkspaceSealOwner,
  sealed: SealedProviderKey,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const key = openSecret(
    ring,
    SEAL_PURPOSE.WORKSPACE_PROVIDER_KEY,
    workspaceProviderNames(owner),
    sealed,
    sealed.sealedKey,
  );

  return key === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(key);
}

export function rewrapWorkspaceProviderKey(
  ring: KeyRing,
  owner: WorkspaceSealOwner,
  sealed: SealedProviderKey,
): Result.Result<SealedProviderKey, ProviderKeyUnreadable> {
  const wrapped = rewrapSecret(
    ring,
    SEAL_PURPOSE.WORKSPACE_PROVIDER_KEY,
    workspaceProviderNames(owner),
    sealed,
  );

  return wrapped === undefined
    ? Result.fail(PROVIDER_KEY_UNREADABLE)
    : Result.succeed({ ...wrapped, sealedKey: sealed.sealedKey });
}

export function sealGitHubToken(
  ring: KeyRing,
  userId: string,
  token: Redacted.Redacted<string>,
): SealedGitHubToken {
  const { sealed, ...wrapped } = sealSecret(ring, SEAL_PURPOSE.GITHUB_TOKEN, [userId], token);

  return { ...wrapped, sealedToken: sealed };
}

export function openGitHubToken(
  ring: KeyRing,
  userId: string,
  sealed: SealedGitHubToken,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const token = openSecret(ring, SEAL_PURPOSE.GITHUB_TOKEN, [userId], sealed, sealed.sealedToken);

  return token === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(token);
}

export function githubTokenOpens(
  ring: KeyRing,
  userId: string,
  sealed: SealedGitHubToken,
): boolean {
  return Result.isSuccess(openGitHubToken(ring, userId, sealed));
}

export function rewrapGitHubToken(
  ring: KeyRing,
  userId: string,
  sealed: SealedGitHubToken,
): Result.Result<SealedGitHubToken, ProviderKeyUnreadable> {
  const wrapped = rewrapSecret(ring, SEAL_PURPOSE.GITHUB_TOKEN, [userId], sealed);

  return wrapped === undefined
    ? Result.fail(PROVIDER_KEY_UNREADABLE)
    : Result.succeed({ ...wrapped, sealedToken: sealed.sealedToken });
}

export function sealMacLaunchSecrets(
  ring: KeyRing,
  owner: MacLaunchOwner,
  secrets: Redacted.Redacted<string>,
): string {
  const sealed = sealSecret(ring, SEAL_PURPOSE.MAC_LAUNCH, [owner.userId, owner.agentId], secrets);

  return encodeSealedColumn(sealed);
}

export function openMacLaunchSecrets(
  ring: KeyRing,
  owner: MacLaunchOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);

  const secrets = openSecret(
    ring,
    SEAL_PURPOSE.MAC_LAUNCH,
    [owner.userId, owner.agentId],
    read.success,
    read.success.sealed,
  );

  return secrets === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(secrets);
}

function sandboxRequestNames(owner: SandboxRequestOwner): SealNames {
  return [owner.userId, owner.deviceId, owner.requestId];
}

function openSealedColumn(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);
  const opened = openSecret(ring, purpose, names, read.success, read.success.sealed);

  return opened === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(opened);
}

export function sealedColumnVersion(column: string): number | undefined {
  return Result.getOrUndefined(decodeSealedColumn(column))?.keyVersion;
}

function rewrapDataKey(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  wrapped: WrappedDataKey,
): Result.Result<WrappedDataKey, ProviderKeyUnreadable> {
  const rewrapped = rewrapSecret(ring, purpose, names, wrapped);

  return rewrapped === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(rewrapped);
}

function rewrapSealedColumn(
  ring: KeyRing,
  purpose: SealPurpose,
  names: SealNames,
  column: string,
): Result.Result<string, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);

  return Result.map(rewrapDataKey(ring, purpose, names, read.success), (wrapped) =>
    encodeSealedColumn({ ...wrapped, sealed: read.success.sealed }),
  );
}

export function sealSandboxRequestArgs(
  ring: KeyRing,
  owner: SandboxRequestOwner,
  args: Redacted.Redacted<string>,
): string {
  return encodeSealedColumn(
    sealSecret(ring, SEAL_PURPOSE.SANDBOX_REQUEST_ARGS, sandboxRequestNames(owner), args),
  );
}

export function openSandboxRequestArgs(
  ring: KeyRing,
  owner: SandboxRequestOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  return openSealedColumn(
    ring,
    SEAL_PURPOSE.SANDBOX_REQUEST_ARGS,
    sandboxRequestNames(owner),
    column,
  );
}

export function sealSandboxRequestOutcome(
  ring: KeyRing,
  owner: SandboxRequestOwner,
  outcome: Redacted.Redacted<string>,
): string {
  return encodeSealedColumn(
    sealSecret(ring, SEAL_PURPOSE.SANDBOX_REQUEST_OUTCOME, sandboxRequestNames(owner), outcome),
  );
}

export function openSandboxRequestOutcome(
  ring: KeyRing,
  owner: SandboxRequestOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  return openSealedColumn(
    ring,
    SEAL_PURPOSE.SANDBOX_REQUEST_OUTCOME,
    sandboxRequestNames(owner),
    column,
  );
}

export function sealConnectToken(
  ring: KeyRing,
  owner: ConnectTokenOwner,
  token: Redacted.Redacted<string>,
): string {
  const names = [owner.connector, owner.subject];

  return encodeSealedColumn(sealSecret(ring, SEAL_PURPOSE.CONNECT_TOKEN, names, token));
}

export function openConnectToken(
  ring: KeyRing,
  owner: ConnectTokenOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  return openSealedColumn(
    ring,
    SEAL_PURPOSE.CONNECT_TOKEN,
    [owner.connector, owner.subject],
    column,
  );
}

export function sealChatGptDeviceCodes(
  ring: KeyRing,
  owner: DeviceLoginOwner,
  codes: Redacted.Redacted<string>,
): string {
  const names = [owner.userId, owner.loginId];

  return encodeSealedColumn(sealSecret(ring, SEAL_PURPOSE.CHATGPT_DEVICE_LOGIN, names, codes));
}

export function openChatGptDeviceCodes(
  ring: KeyRing,
  owner: DeviceLoginOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);

  const codes = openSecret(
    ring,
    SEAL_PURPOSE.CHATGPT_DEVICE_LOGIN,
    [owner.userId, owner.loginId],
    read.success,
    read.success.sealed,
  );

  return codes === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(codes);
}

export function sealWorkspaceVariable(
  ring: KeyRing,
  owner: WorkspaceVariableOwner,
  value: Redacted.Redacted<string>,
): SealedWorkspaceVariable {
  const names = [owner.organizationId, owner.name];
  const { sealed, ...wrapped } = sealSecret(ring, SEAL_PURPOSE.WORKSPACE_ENVIRONMENT, names, value);

  return { ...wrapped, sealedValue: sealed };
}

export function openWorkspaceVariable(
  ring: KeyRing,
  owner: WorkspaceVariableOwner,
  sealed: SealedWorkspaceVariable,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const value = openSecret(
    ring,
    SEAL_PURPOSE.WORKSPACE_ENVIRONMENT,
    [owner.organizationId, owner.name],
    sealed,
    sealed.sealedValue,
  );

  return value === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(value);
}

export function rewrapWorkspaceVariable(
  ring: KeyRing,
  owner: WorkspaceVariableOwner,
  wrapped: WrappedDataKey,
): Result.Result<WrappedDataKey, ProviderKeyUnreadable> {
  return rewrapDataKey(
    ring,
    SEAL_PURPOSE.WORKSPACE_ENVIRONMENT,
    [owner.organizationId, owner.name],
    wrapped,
  );
}

function agentVariableNames(owner: AgentVariableOwner): SealNames {
  return [owner.organizationId, owner.agentId, owner.name];
}

export function sealAgentVariable(
  ring: KeyRing,
  owner: AgentVariableOwner,
  value: Redacted.Redacted<string>,
): SealedWorkspaceVariable {
  const names = agentVariableNames(owner);
  const { sealed, ...wrapped } = sealSecret(ring, SEAL_PURPOSE.AGENT_ENVIRONMENT, names, value);

  return { ...wrapped, sealedValue: sealed };
}

export function openAgentVariable(
  ring: KeyRing,
  owner: AgentVariableOwner,
  sealed: SealedWorkspaceVariable,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const value = openSecret(
    ring,
    SEAL_PURPOSE.AGENT_ENVIRONMENT,
    agentVariableNames(owner),
    sealed,
    sealed.sealedValue,
  );

  return value === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(value);
}

export function rewrapAgentVariable(
  ring: KeyRing,
  owner: AgentVariableOwner,
  wrapped: WrappedDataKey,
): Result.Result<WrappedDataKey, ProviderKeyUnreadable> {
  return rewrapDataKey(ring, SEAL_PURPOSE.AGENT_ENVIRONMENT, agentVariableNames(owner), wrapped);
}

export function sealCustomMcpCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  credential: Redacted.Redacted<string>,
): SealedCustomMcpCredential {
  const names = [owner.userId, owner.serverId];

  const { sealed, ...wrapped } = sealSecret(
    ring,
    SEAL_PURPOSE.CUSTOM_MCP_SERVER,
    names,
    credential,
  );

  return { ...wrapped, sealedCredential: sealed };
}

export function openCustomMcpCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  sealed: SealedCustomMcpCredential,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const credential = openSecret(
    ring,
    SEAL_PURPOSE.CUSTOM_MCP_SERVER,
    [owner.userId, owner.serverId],
    sealed,
    sealed.sealedCredential,
  );

  return credential === undefined
    ? Result.fail(PROVIDER_KEY_UNREADABLE)
    : Result.succeed(credential);
}

export function rewrapCustomMcpCredential(
  ring: KeyRing,
  owner: CustomMcpCredentialOwner,
  wrapped: WrappedDataKey,
): Result.Result<WrappedDataKey, ProviderKeyUnreadable> {
  return rewrapDataKey(
    ring,
    SEAL_PURPOSE.CUSTOM_MCP_SERVER,
    [owner.userId, owner.serverId],
    wrapped,
  );
}

export function sealSlackBotToken(
  ring: KeyRing,
  owner: SlackBotTokenOwner,
  token: Redacted.Redacted<string>,
): SealedSlackBotToken {
  const names = [owner.organizationId, owner.teamId];
  const { sealed, ...wrapped } = sealSecret(ring, SEAL_PURPOSE.SLACK_BOT_TOKEN, names, token);

  return { ...wrapped, sealedToken: sealed };
}

export function openSlackBotToken(
  ring: KeyRing,
  owner: SlackBotTokenOwner,
  sealed: SealedSlackBotToken,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const token = openSecret(
    ring,
    SEAL_PURPOSE.SLACK_BOT_TOKEN,
    [owner.organizationId, owner.teamId],
    sealed,
    sealed.sealedToken,
  );

  return token === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(token);
}

export function rewrapSlackBotToken(
  ring: KeyRing,
  owner: SlackBotTokenOwner,
  wrapped: WrappedDataKey,
): Result.Result<WrappedDataKey, ProviderKeyUnreadable> {
  return rewrapDataKey(
    ring,
    SEAL_PURPOSE.SLACK_BOT_TOKEN,
    [owner.organizationId, owner.teamId],
    wrapped,
  );
}

function slackManagerNames(owner: SlackManagerAppOwner): SealNames {
  return [owner.organizationId, owner.agentId, owner.appId];
}

export function sealSlackManagerSecret(
  ring: KeyRing,
  owner: SlackManagerAppOwner,
  which: SlackManagerSecret,
  secret: Redacted.Redacted<string>,
): string {
  const purpose = SLACK_MANAGER_PURPOSE[which];

  return encodeSealedColumn(sealSecret(ring, purpose, slackManagerNames(owner), secret));
}

export function openSlackManagerSecret(
  ring: KeyRing,
  owner: SlackManagerAppOwner,
  which: SlackManagerSecret,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);

  const secret = openSecret(
    ring,
    SLACK_MANAGER_PURPOSE[which],
    slackManagerNames(owner),
    read.success,
    read.success.sealed,
  );

  return secret === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(secret);
}

export function rewrapSlackManagerSecret(
  ring: KeyRing,
  owner: SlackManagerAppOwner,
  which: SlackManagerSecret,
  column: string,
): Result.Result<string, ProviderKeyUnreadable> {
  return rewrapSealedColumn(ring, SLACK_MANAGER_PURPOSE[which], slackManagerNames(owner), column);
}

function slackConfigNames(owner: SlackConfigTokenOwner): SealNames {
  return [owner.organizationId, owner.userId, owner.teamId];
}

export function sealSlackConfigToken(
  ring: KeyRing,
  owner: SlackConfigTokenOwner,
  which: SlackConfigTokenKind,
  token: Redacted.Redacted<string>,
): string {
  const purpose = SLACK_CONFIG_PURPOSE[which];

  return encodeSealedColumn(sealSecret(ring, purpose, slackConfigNames(owner), token));
}

export function openSlackConfigToken(
  ring: KeyRing,
  owner: SlackConfigTokenOwner,
  which: SlackConfigTokenKind,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  const read = decodeSealedColumn(column);

  if (Result.isFailure(read)) return Result.fail(PROVIDER_KEY_UNREADABLE);

  const token = openSecret(
    ring,
    SLACK_CONFIG_PURPOSE[which],
    slackConfigNames(owner),
    read.success,
    read.success.sealed,
  );

  return token === undefined ? Result.fail(PROVIDER_KEY_UNREADABLE) : Result.succeed(token);
}

export function rewrapSlackConfigToken(
  ring: KeyRing,
  owner: SlackConfigTokenOwner,
  which: SlackConfigTokenKind,
  column: string,
): Result.Result<string, ProviderKeyUnreadable> {
  return rewrapSealedColumn(ring, SLACK_CONFIG_PURPOSE[which], slackConfigNames(owner), column);
}

function slackMemberNames(owner: SlackMemberTokenOwner): SealNames {
  return [owner.organizationId, owner.userId, owner.teamId];
}

export function sealSlackMemberToken(
  ring: KeyRing,
  owner: SlackMemberTokenOwner,
  token: Redacted.Redacted<string>,
): string {
  return encodeSealedColumn(
    sealSecret(ring, SEAL_PURPOSE.SLACK_MEMBER_TOKEN, slackMemberNames(owner), token),
  );
}

export function openSlackMemberToken(
  ring: KeyRing,
  owner: SlackMemberTokenOwner,
  column: string,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  return openSealedColumn(ring, SEAL_PURPOSE.SLACK_MEMBER_TOKEN, slackMemberNames(owner), column);
}

export function rewrapSlackMemberToken(
  ring: KeyRing,
  owner: SlackMemberTokenOwner,
  column: string,
): Result.Result<string, ProviderKeyUnreadable> {
  return rewrapSealedColumn(ring, SEAL_PURPOSE.SLACK_MEMBER_TOKEN, slackMemberNames(owner), column);
}
