import { APP_FLAVOR } from "./app-flavor.js";
import type { AppIdentityContext } from "./app-identity.js";

export const SENTRY_ENVIRONMENT = {
  PRODUCTION: "production",
  TEST: "test",
  PREVIEW: "preview",
  DEVELOPMENT: "development",
} as const;

export type SentryEnvironment = (typeof SENTRY_ENVIRONMENT)[keyof typeof SENTRY_ENVIRONMENT];

export function sentryEnvironment({
  packaged,
  developerIdSigned,
  flavor,
}: Pick<AppIdentityContext, "packaged" | "developerIdSigned" | "flavor">): SentryEnvironment {
  if (!packaged) return SENTRY_ENVIRONMENT.DEVELOPMENT;

  if (flavor.flavor === APP_FLAVOR.PREVIEW) return SENTRY_ENVIRONMENT.PREVIEW;

  return developerIdSigned ? SENTRY_ENVIRONMENT.PRODUCTION : SENTRY_ENVIRONMENT.TEST;
}
