import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "./integration-wire.js";
import { matchesTokens, searchTokens } from "./search-tokens.js";

const INTEGRATION_KEYWORDS = {
  [INTEGRATION_PROVIDER.EXECUTOR]:
    "executor.sh gateway apps tools apis automations skills openapi graphql",
  [INTEGRATION_PROVIDER.GITHUB]: "git repositories issues pull requests actions code organization",
  [INTEGRATION_PROVIDER.GMAIL]: "google email mail inbox messages threads drafts labels workspace",
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]:
    "calendar events meetings schedule invites invitations free time workspace",
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: "drive files folders documents docs sheets slides workspace",
  [INTEGRATION_PROVIDER.GRANOLA]: "meetings notes transcripts calls",
  [INTEGRATION_PROVIDER.LINEAR]: "issues tracker projects cycles",
  [INTEGRATION_PROVIDER.LUMA]: "events calendar calendars guests rsvp invites tickets",
  [INTEGRATION_PROVIDER.MERCURY]: "bank banking accounts transactions payments finance",
  [INTEGRATION_PROVIDER.NEON]: "postgres database sql branches projects",
  [INTEGRATION_PROVIDER.NOTION]: "pages docs wiki databases comments notes",
  [INTEGRATION_PROVIDER.POSTHOG]: "analytics events feature flags experiments insights",
  [INTEGRATION_PROVIDER.RESEND]:
    "email mail send transactional broadcasts delivery logs domains contacts",
  [INTEGRATION_PROVIDER.SENTRY]: "errors crashes exceptions monitoring traces releases issues",
  [INTEGRATION_PROVIDER.SLACK]: "chat messages channels threads team bot managers",
  [INTEGRATION_PROVIDER.STRIPE]:
    "payments billing subscriptions invoices customers refunds checkout revenue",
  [INTEGRATION_PROVIDER.SUPABASE]: "postgres database sql auth storage edge functions",
  [INTEGRATION_PROVIDER.VERCEL]: "deployments hosting logs domains projects",
  [INTEGRATION_PROVIDER.YCOMBINATOR]: "yc bookface startups companies founders investors hiring",
} as const satisfies Record<IntegrationProvider, string>;

export function integrationLines(provider: IntegrationProvider): readonly string[] {
  return [INTEGRATION_NAME[provider], INTEGRATION_KEYWORDS[provider]];
}

export function integrationFound(
  provider: IntegrationProvider,
  tokens: readonly string[],
): boolean {
  return matchesTokens(integrationLines(provider), tokens);
}

export function integrationNamed(provider: IntegrationProvider, query: string): boolean {
  const tokens = searchTokens(query);

  return tokens.length > 0 && integrationFound(provider, tokens);
}
