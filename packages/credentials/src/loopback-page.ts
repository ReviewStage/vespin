import { authPageDocument } from "@repo/features/auth-page-document";
import { AUTH_PAGE_MARK } from "@repo/features/auth-page-kind";
import type { LandingTone } from "@repo/features/landing-outcome";

export const LOOPBACK_CONNECTION_SOURCE = {
  GOOGLE: AUTH_PAGE_MARK.GOOGLE,
  GITHUB: AUTH_PAGE_MARK.GITHUB,
} as const;

export type LoopbackConnectionSource =
  (typeof LOOPBACK_CONNECTION_SOURCE)[keyof typeof LOOPBACK_CONNECTION_SOURCE];

interface LoopbackPage {
  tone: LandingTone;
  title: string;
  body: string;
  source?: LoopbackConnectionSource | undefined;
}

export function accountLoopbackPage(page: LoopbackPage): string {
  return authPageDocument({
    mark: page.source ?? AUTH_PAGE_MARK.VESPIN,
    tone: page.tone,
    title: page.title,
    description: page.body,
  });
}
