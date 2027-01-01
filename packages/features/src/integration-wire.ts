import { WireValueSchema } from "@repo/wire";
import { verbatimJsonSchema } from "@repo/wire/effect";
import {
  type GitHubSignInStanding,
  INTEGRATION_ADD_ACCOUNT,
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_QUERY,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  integrationConnectionNameSchema,
  integrationConnectionOf,
} from "@repo/wire/integrations";
import { Schema as EffectSchema } from "effect";

export { agentServerNamed, agentServerNameSchema } from "@repo/wire/agents";

export {
  type GitHubSignInStanding,
  INTEGRATION_ADD_ACCOUNT,
  INTEGRATION_LABEL_MAX,
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_QUERY,
  INTEGRATION_SIGN_IN_FAILURE,
  INTEGRATION_STATUS,
  INTEGRATION_TOOLS_PROBLEM,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationSignInFailure,
  type IntegrationStatus,
  type IntegrationToolsAnswer,
  type IntegrationToolsProblemReason,
  integrationAccountAnswerSchema,
  integrationAccountSchema,
  integrationConnectionNameSchema,
  integrationConnectionOf,
  integrationProviderFromWire,
  integrationProviderSchema,
  integrationRenameRequestSchema,
  integrationStatusesAnswerSchema,
  integrationToolsAnswerSchema,
} from "@repo/wire/integrations";

export const INTEGRATION_NAME = {
  [INTEGRATION_PROVIDER.EXECUTOR]: "Executor",
  [INTEGRATION_PROVIDER.GITHUB]: "GitHub",
  [INTEGRATION_PROVIDER.GMAIL]: "Gmail",
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: "Google Calendar",
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: "Google Drive",
  [INTEGRATION_PROVIDER.GRANOLA]: "Granola",
  [INTEGRATION_PROVIDER.LINEAR]: "Linear",
  [INTEGRATION_PROVIDER.LUMA]: "Luma",
  [INTEGRATION_PROVIDER.MERCURY]: "Mercury",
  [INTEGRATION_PROVIDER.NEON]: "Neon",
  [INTEGRATION_PROVIDER.NOTION]: "Notion",
  [INTEGRATION_PROVIDER.POSTHOG]: "PostHog",
  [INTEGRATION_PROVIDER.RESEND]: "Resend",
  [INTEGRATION_PROVIDER.SENTRY]: "Sentry",
  [INTEGRATION_PROVIDER.SLACK]: "Slack",
  [INTEGRATION_PROVIDER.STRIPE]: "Stripe",
  [INTEGRATION_PROVIDER.SUPABASE]: "Supabase",
  [INTEGRATION_PROVIDER.VERCEL]: "Vercel",
  [INTEGRATION_PROVIDER.YCOMBINATOR]: "Y Combinator",
} as const satisfies Record<IntegrationProvider, string>;

export const INTEGRATION_PURPOSE = {
  [INTEGRATION_PROVIDER.EXECUTOR]:
    "Agents can use the apps, APIs, and skills you set up in Executor.",
  [INTEGRATION_PROVIDER.GITHUB]:
    "Agents can work in repositories where the GitHub App is installed.",
  [INTEGRATION_PROVIDER.GMAIL]: "Agents can read your mail and write drafts.",
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]:
    "Agents can read and change events, and answer invitations.",
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: "Agents can search, read, and create files and folders.",
  [INTEGRATION_PROVIDER.GRANOLA]: "Agents can read your meeting notes and transcripts.",
  [INTEGRATION_PROVIDER.LINEAR]: "Agents can read and update issues, projects, and cycles.",
  [INTEGRATION_PROVIDER.LUMA]:
    "Agents can find events, and manage the events and calendars you host.",
  [INTEGRATION_PROVIDER.MERCURY]:
    "Agents can read accounts and transactions, and request payments.",
  [INTEGRATION_PROVIDER.NEON]: "Agents can manage Postgres projects and branches, and run SQL.",
  [INTEGRATION_PROVIDER.NOTION]: "Agents can read and update pages, databases, and comments.",
  [INTEGRATION_PROVIDER.POSTHOG]: "Agents can query analytics, and change flags and experiments.",
  [INTEGRATION_PROVIDER.RESEND]: "Agents can send email and read delivery logs.",
  [INTEGRATION_PROVIDER.SENTRY]: "Agents can read errors and traces, and update issues.",
  [INTEGRATION_PROVIDER.SLACK]: "Agents can search, read, and send messages.",
  [INTEGRATION_PROVIDER.STRIPE]:
    "Agents can read and change payments, customers, and subscriptions.",
  [INTEGRATION_PROVIDER.SUPABASE]: "Agents can run SQL, read logs, and deploy edge functions.",
  [INTEGRATION_PROVIDER.VERCEL]: "Agents can read deployments and logs, and manage domains.",
  [INTEGRATION_PROVIDER.YCOMBINATOR]:
    "Agents can search Bookface companies, founders, and investors.",
} as const satisfies Record<IntegrationProvider, string>;

export const INTEGRATION_GRANT = {
  CONNECT: "connect",
  GITHUB_SIGN_IN: "github-sign-in",
} as const;

export type IntegrationGrant = (typeof INTEGRATION_GRANT)[keyof typeof INTEGRATION_GRANT];

export const INTEGRATION_GRANT_OF = {
  [INTEGRATION_PROVIDER.EXECUTOR]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.GITHUB]: INTEGRATION_GRANT.GITHUB_SIGN_IN,
  [INTEGRATION_PROVIDER.GMAIL]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.GRANOLA]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.LUMA]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.MERCURY]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.NEON]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.NOTION]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.POSTHOG]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.RESEND]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.SENTRY]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.SLACK]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.STRIPE]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.SUPABASE]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.VERCEL]: INTEGRATION_GRANT.CONNECT,
  [INTEGRATION_PROVIDER.YCOMBINATOR]: INTEGRATION_GRANT.CONNECT,
} as const satisfies Record<IntegrationProvider, IntegrationGrant>;

export const INTEGRATION_NAMES_ACCOUNT = {
  [INTEGRATION_PROVIDER.EXECUTOR]: false,
  [INTEGRATION_PROVIDER.GITHUB]: false,
  [INTEGRATION_PROVIDER.GMAIL]: true,
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: true,
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: true,
  [INTEGRATION_PROVIDER.GRANOLA]: true,
  [INTEGRATION_PROVIDER.LINEAR]: false,
  [INTEGRATION_PROVIDER.LUMA]: false,
  [INTEGRATION_PROVIDER.MERCURY]: true,
  [INTEGRATION_PROVIDER.NEON]: true,
  [INTEGRATION_PROVIDER.NOTION]: true,
  [INTEGRATION_PROVIDER.POSTHOG]: true,
  [INTEGRATION_PROVIDER.RESEND]: false,
  [INTEGRATION_PROVIDER.SENTRY]: true,
  [INTEGRATION_PROVIDER.SLACK]: false,
  [INTEGRATION_PROVIDER.STRIPE]: false,
  [INTEGRATION_PROVIDER.SUPABASE]: true,
  [INTEGRATION_PROVIDER.VERCEL]: true,
  [INTEGRATION_PROVIDER.YCOMBINATOR]: true,
} as const satisfies Record<IntegrationProvider, boolean>;

const INTEGRATION_HOSTS = {
  [INTEGRATION_PROVIDER.EXECUTOR]: [],
  [INTEGRATION_PROVIDER.GITHUB]: ["github.com"],
  [INTEGRATION_PROVIDER.GMAIL]: ["mail.google.com"],
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: ["calendar.google.com", "calendar.app.google"],
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: ["drive.google.com"],
  [INTEGRATION_PROVIDER.GRANOLA]: ["granola.ai"],
  [INTEGRATION_PROVIDER.LINEAR]: ["linear.app"],
  [INTEGRATION_PROVIDER.LUMA]: ["luma.com", "lu.ma"],
  [INTEGRATION_PROVIDER.MERCURY]: ["mercury.com"],
  [INTEGRATION_PROVIDER.NEON]: ["neon.tech"],
  [INTEGRATION_PROVIDER.NOTION]: ["notion.com", "notion.so", "notion.site"],
  [INTEGRATION_PROVIDER.POSTHOG]: ["posthog.com"],
  [INTEGRATION_PROVIDER.RESEND]: ["resend.com"],
  [INTEGRATION_PROVIDER.SENTRY]: ["sentry.io"],
  [INTEGRATION_PROVIDER.SLACK]: ["slack.com"],
  [INTEGRATION_PROVIDER.STRIPE]: ["stripe.com"],
  [INTEGRATION_PROVIDER.SUPABASE]: ["supabase.com"],
  [INTEGRATION_PROVIDER.VERCEL]: ["vercel.com"],
  [INTEGRATION_PROVIDER.YCOMBINATOR]: ["ycombinator.com"],
} as const satisfies Record<IntegrationProvider, readonly string[]>;

export function integrationOfHost(host: string): IntegrationProvider | undefined {
  const asked = host.toLowerCase();

  return INTEGRATION_PROVIDER_LIST.find((provider) =>
    INTEGRATION_HOSTS[provider].some((own) => asked === own || asked.endsWith(`.${own}`)),
  );
}

export function mintIntegrationConnectionName(
  provider: IntegrationProvider,
  taken: readonly string[],
): string {
  if (!taken.includes(provider)) return provider;
  let place = 2;

  while (taken.includes(`${provider}-${place}`)) place += 1;

  return `${provider}-${place}`;
}

export const INTEGRATION_REMOTE_TOOL = {
  [INTEGRATION_PROVIDER.EXECUTOR]: "executor_remote",
  [INTEGRATION_PROVIDER.GITHUB]: "github_remote",
  [INTEGRATION_PROVIDER.GMAIL]: "gmail_remote",
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: "google_calendar_remote",
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: "google_drive_remote",
  [INTEGRATION_PROVIDER.GRANOLA]: "granola_remote",
  [INTEGRATION_PROVIDER.LINEAR]: "linear_remote",
  [INTEGRATION_PROVIDER.LUMA]: "luma_remote",
  [INTEGRATION_PROVIDER.MERCURY]: "mercury_remote",
  [INTEGRATION_PROVIDER.NEON]: "neon_remote",
  [INTEGRATION_PROVIDER.NOTION]: "notion_remote",
  [INTEGRATION_PROVIDER.POSTHOG]: "posthog_remote",
  [INTEGRATION_PROVIDER.RESEND]: "resend_remote",
  [INTEGRATION_PROVIDER.SENTRY]: "sentry_remote",
  [INTEGRATION_PROVIDER.SLACK]: "slack_remote",
  [INTEGRATION_PROVIDER.STRIPE]: "stripe_remote",
  [INTEGRATION_PROVIDER.SUPABASE]: "supabase_remote",
  [INTEGRATION_PROVIDER.VERCEL]: "vercel_remote",
  [INTEGRATION_PROVIDER.YCOMBINATOR]: "ycombinator_remote",
} as const satisfies Record<IntegrationProvider, string>;

export function integrationOfRemoteTool(tool: string): IntegrationProvider | undefined {
  return INTEGRATION_PROVIDER_LIST.find((provider) => INTEGRATION_REMOTE_TOOL[provider] === tool);
}

const REMOTE_TOOL_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/u;

export const integrationRemoteCallSchema = EffectSchema.Struct({
  remoteTool: EffectSchema.String.check(EffectSchema.isPattern(REMOTE_TOOL_PATTERN)),
  parentCallId: EffectSchema.String,
  input: verbatimJsonSchema(WireValueSchema, { type: "object", additionalProperties: true }),
  connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  account: EffectSchema.optionalKey(EffectSchema.String),
});

export type IntegrationRemoteCall = typeof integrationRemoteCallSchema.Type;

export const INTEGRATION_ACCOUNTS_MAX = 5;

export interface IntegrationAccountTarget {
  readonly connection?: string | undefined;
  readonly add?: boolean | undefined;
  readonly workspaceId?: string | undefined;
}

function accountQuery(target: IntegrationAccountTarget = {}) {
  return {
    ...(target.connection !== undefined
      ? { [INTEGRATION_QUERY.CONNECTION]: target.connection }
      : undefined),
    ...(target.add === true ? { [INTEGRATION_QUERY.ADD]: INTEGRATION_ADD_ACCOUNT } : undefined),
    ...(target.workspaceId !== undefined
      ? { [INTEGRATION_QUERY.WORKSPACE]: target.workspaceId }
      : undefined),
  };
}

export function integrationAccountInput(
  provider: IntegrationProvider,
  target?: IntegrationAccountTarget,
) {
  const query = accountQuery(target);

  return { params: { provider }, ...(Object.keys(query).length > 0 ? { query } : undefined) };
}

export function integrationLabelUnread(
  provider: IntegrationProvider,
  label: string | null | undefined,
): boolean {
  return (
    label === null || label === undefined || (label === "" && INTEGRATION_NAMES_ACCOUNT[provider])
  );
}

export function integrationAccountLabel(account: {
  readonly connection: string;
  readonly label?: string | undefined;
}): string {
  if (account.label !== undefined && account.label.trim() !== "") return account.label;

  return `Account ${integrationConnectionOf(account.connection)?.place ?? 1}`;
}

function sharedNames(called: readonly (readonly [string, string])[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();

  for (const [, name] of called) (seen.has(name) ? shared : seen).add(name);

  return shared;
}

export function integrationAccountNames(
  accounts: readonly { readonly connection: string; readonly label?: string | undefined }[],
): ReadonlyMap<string, string> {
  const placeOf = (connection: string) => integrationConnectionOf(connection)?.place ?? 1;

  let called = accounts.map(
    (account) => [account.connection, integrationAccountLabel(account)] as const,
  );

  for (let shared = sharedNames(called); shared.size > 0; shared = sharedNames(called)) {
    const alike = shared;
    called = called.map(
      ([connection, name]) =>
        [connection, alike.has(name) ? `${name} (${placeOf(connection)})` : name] as const,
    );
  }

  return new Map(called);
}

export function githubSignInAccounts({
  status,
  login,
}: GitHubSignInStanding): readonly IntegrationAccount[] {
  const provider = INTEGRATION_PROVIDER.GITHUB;

  return status === INTEGRATION_STATUS.CONNECTED && login !== undefined
    ? [{ provider, connection: provider, label: login, status }]
    : [];
}

export function callAccountNames(
  accounts: readonly {
    readonly provider: IntegrationProvider;
    readonly connection: string;
    readonly label?: string | undefined;
  }[],
): ReadonlyMap<string, string> {
  return new Map(
    INTEGRATION_PROVIDER_LIST.flatMap((provider) => {
      const held = accounts.filter((account) => account.provider === provider);

      if (held.length < 2) return [];

      return [...integrationAccountNames(held)].filter(
        ([connection]) =>
          provider !== INTEGRATION_PROVIDER.LINEAR ||
          integrationConnectionOf(connection)?.place !== 1,
      );
    }),
  );
}

export const INTEGRATION_LANDING = {
  PATH: "/integration-connected",
  PROVIDER_PARAM: "provider",
  STATUS_PARAM: "status",
} as const;

export const INTEGRATION_LANDING_STATUS = {
  CONNECTED: "connected",
  NOT_COMPLETED: "not-completed",
  EXPIRED: "expired",
  UNAVAILABLE: "unavailable",
  ALREADY_CONNECTED: "already-connected",
  NOT_PERMITTED: "not-permitted",
} as const;

export type IntegrationLandingStatus =
  (typeof INTEGRATION_LANDING_STATUS)[keyof typeof INTEGRATION_LANDING_STATUS];

export interface IntegrationLanding {
  readonly provider: IntegrationProvider | undefined;
  readonly status: IntegrationLandingStatus;
}

const isIntegrationLandingStatus = EffectSchema.is(
  EffectSchema.Literals(Object.values(INTEGRATION_LANDING_STATUS)),
);

export function integrationLandingStatusFromWire(
  value: string | null,
): IntegrationLandingStatus | undefined {
  return isIntegrationLandingStatus(value) ? value : undefined;
}

export function integrationLandingPath(
  provider: IntegrationProvider | undefined,
  status: IntegrationLandingStatus,
): string {
  const query = new URLSearchParams();

  if (provider !== undefined) query.set(INTEGRATION_LANDING.PROVIDER_PARAM, provider);
  query.set(INTEGRATION_LANDING.STATUS_PARAM, status);

  return `${INTEGRATION_LANDING.PATH}?${query}`;
}
