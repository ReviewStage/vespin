// auth-page-kind.ts -- which mark and badge a one-document auth page draws, apart from its art so the art's generator can read them.

import { LANDING_TONE } from "./landing-outcome.js";

/** Whose mark the page's ring holds: the app's own, or an identity provider's. */
export const AUTH_PAGE_MARK = { VESPIN: "vespin", GOOGLE: "google", GITHUB: "github" } as const;

export type AuthPageMark = (typeof AUTH_PAGE_MARK)[keyof typeof AUTH_PAGE_MARK];

/** The badge on the ring: a landing's outcome, or none for a page that reports none. */
export const AUTH_PAGE_TONE = { ...LANDING_TONE, NONE: "none" } as const;

export type AuthPageTone = (typeof AUTH_PAGE_TONE)[keyof typeof AUTH_PAGE_TONE];
