import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import { LINK_SITE, type LinkSite } from "@repo/features/link-site";

export const INTEGRATION_MARK_ASSET = {
  [INTEGRATION_PROVIDER.EXECUTOR]: "IntegrationMarks/executor",
  [INTEGRATION_PROVIDER.GITHUB]: "IntegrationMarks/github",
  [INTEGRATION_PROVIDER.GMAIL]: "IntegrationMarks/gmail",
  [INTEGRATION_PROVIDER.GOOGLE_CALENDAR]: "IntegrationMarks/google-calendar",
  [INTEGRATION_PROVIDER.GOOGLE_DRIVE]: "IntegrationMarks/google-drive",
  [INTEGRATION_PROVIDER.GRANOLA]: "IntegrationMarks/granola",
  [INTEGRATION_PROVIDER.LINEAR]: "IntegrationMarks/linear",
  [INTEGRATION_PROVIDER.LUMA]: "IntegrationMarks/luma",
  [INTEGRATION_PROVIDER.MERCURY]: "IntegrationMarks/mercury",
  [INTEGRATION_PROVIDER.NEON]: "IntegrationMarks/neon",
  [INTEGRATION_PROVIDER.NOTION]: "IntegrationMarks/notion",
  [INTEGRATION_PROVIDER.POSTHOG]: "IntegrationMarks/posthog",
  [INTEGRATION_PROVIDER.RESEND]: "IntegrationMarks/resend",
  [INTEGRATION_PROVIDER.SENTRY]: "IntegrationMarks/sentry",
  [INTEGRATION_PROVIDER.SLACK]: "IntegrationMarks/slack",
  [INTEGRATION_PROVIDER.STRIPE]: "IntegrationMarks/stripe",
  [INTEGRATION_PROVIDER.SUPABASE]: "IntegrationMarks/supabase",
  [INTEGRATION_PROVIDER.VERCEL]: "IntegrationMarks/vercel",
  [INTEGRATION_PROVIDER.YCOMBINATOR]: "IntegrationMarks/ycombinator",
} as const satisfies Record<IntegrationProvider, string>;

export type IntegrationMarkAsset = (typeof INTEGRATION_MARK_ASSET)[IntegrationProvider];

export const LINK_SITE_MARK_ASSET = {
  [LINK_SITE.GOOGLE_MAPS]: "IntegrationMarks/google-maps",
  [LINK_SITE.GOOGLE_DOCS]: "IntegrationMarks/google-docs",
  [LINK_SITE.GOOGLE_SHEETS]: "IntegrationMarks/google-sheets",
  [LINK_SITE.GOOGLE_SLIDES]: "IntegrationMarks/google-slides",
  [LINK_SITE.GOOGLE_FORMS]: "IntegrationMarks/google-forms",
  [LINK_SITE.GOOGLE_DRIVE]: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GOOGLE_DRIVE],
  [LINK_SITE.GOOGLE_CALENDAR]: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GOOGLE_CALENDAR],
  [LINK_SITE.GOOGLE_MEET]: "IntegrationMarks/google-meet",
  [LINK_SITE.GMAIL]: INTEGRATION_MARK_ASSET[INTEGRATION_PROVIDER.GMAIL],
  [LINK_SITE.YOUTUBE]: "IntegrationMarks/youtube",
  [LINK_SITE.X]: "IntegrationMarks/x",
} as const satisfies Record<LinkSite, string>;

export const INTEGRATION_MARK_TEMPLATE: ReadonlySet<IntegrationProvider | LinkSite> = new Set([
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.LUMA,
  INTEGRATION_PROVIDER.VERCEL,
  LINK_SITE.X,
]);

export const TEMPLATE_MARK_ASSETS: ReadonlySet<IntegrationMarkAsset> = new Set(
  Object.values(INTEGRATION_PROVIDER)
    .filter((provider) => INTEGRATION_MARK_TEMPLATE.has(provider))
    .map((provider) => INTEGRATION_MARK_ASSET[provider]),
);
