import type { SignIn } from "./integration-sign-in.js";
import { SIGN_IN_ACTION } from "./integration-sign-in.js";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "./integration-wire.js";
import { VERB } from "./words.js";

export const CUSTOM_MCP_SECTION_HEAD = "Custom MCP servers";

export const INTEGRATIONS_PAGE_WORDS = {
  READ_FAILED: "Couldn't load your integrations.",
  NONE_OFFERED: "No apps available",
  NOT_OFFERED: (name: string) => `${name} isn't available here.`,
  SEARCH: "Search apps",
  NO_MATCH: (query: string) => `No apps match “${query.trim()}”`,
} as const;

export const DISCORD_ROW_WORDS = {
  NAME: "Discord",
  DESCRIPTION: "Your managers can read public channels and threads in your Discord server.",
  KEYWORDS: "chat messages channels threads community server",
} as const;

export const INTEGRATION_ROW_WORDS = {
  CHECKING: "Checking…",
  NOT_OPENED: "Your browser could not be opened to sign in. Try again.",
  GITHUB_SIGN_IN: "Uses your GitHub sign-in",
  CONNECT: "Connect",
  RECONNECT: VERB.RECONNECT,
  DISCONNECT: "Disconnect",
  ADD_ACCOUNT: "Add account",
  RENAME: "Rename",
} as const;

export const NO_ACCOUNT_WORDS = "No account connected";

const WORKSPACE_APPS: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.SENTRY,
  INTEGRATION_PROVIDER.SLACK,
]);

export function connectAccountWords(provider: IntegrationProvider): string {
  return WORKSPACE_APPS.has(provider) ? "Connect account" : INTEGRATION_ROW_WORDS.CONNECT;
}

export function yourAccountWords(provider: IntegrationProvider): string {
  return `${INTEGRATION_NAME[provider]} account`;
}

export const INTEGRATION_REFUSED = {
  CONNECT: (name: string) => `${name} could not be connected. Try again.`,
  DISCONNECT: (name: string) => `${name} could not be disconnected. Try again.`,
  CANCEL: (name: string) => `The sign-in to ${name} could not be canceled. Try again.`,
  RENAME: (name: string) => `${name} could not be renamed. Try again.`,
} as const;

export function grantLabel(
  status: IntegrationStatus | undefined,
  signIn: SignIn | undefined,
): string {
  if (status === INTEGRATION_STATUS.CONNECTED) return INTEGRATION_ROW_WORDS.RECONNECT;

  if (signIn !== undefined) return SIGN_IN_ACTION.TRY_AGAIN;

  return status === INTEGRATION_STATUS.EXPIRED
    ? INTEGRATION_ROW_WORDS.RECONNECT
    : INTEGRATION_ROW_WORDS.CONNECT;
}

export function disconnectQuestion(
  name: string,
  provider: IntegrationProvider,
  { bySignIn, several }: { readonly bySignIn: boolean; readonly several: boolean },
) {
  const providerName = INTEGRATION_NAME[provider];

  return {
    title: `Disconnect ${name}?`,
    body: bySignIn
      ? "Agents lose GitHub until you connect it again."
      : several
        ? `Agents lose this account. Your other ${providerName} accounts stay connected.`
        : `Agents lose ${providerName} until you connect it again.`,
    verb: `Disconnect ${providerName}`,
    running: "Disconnecting",
  } as const;
}
