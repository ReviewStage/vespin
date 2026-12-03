// auth-page-document.ts -- one HTML document drawn as `@repo/ui`'s AuthPage, for a page served apart from the site's bundle.

import { AUTH_PAGE_ART } from "./generated/auth-page-art.js";
import { LANDING_TONE } from "./landing-outcome.js";

/** Whose mark the page's ring holds: the app's own, or an identity provider's. */
export const AUTH_PAGE_MARK = { VESPIN: "vespin", GOOGLE: "google", GITHUB: "github" } as const;

export type AuthPageMark = (typeof AUTH_PAGE_MARK)[keyof typeof AUTH_PAGE_MARK];

/** The badge on the ring: a landing's outcome, or none for a page that reports none. */
export const AUTH_PAGE_TONE = { ...LANDING_TONE, NONE: "none" } as const;

export type AuthPageTone = (typeof AUTH_PAGE_TONE)[keyof typeof AUTH_PAGE_TONE];

export interface AuthPageDocument {
  readonly mark: AuthPageMark;
  readonly tone: AuthPageTone;
  readonly title: string;
  readonly description: string;
  readonly action?: { readonly label: string; readonly href: string } | undefined;
  /** Markup set in the head ahead of the title, the caller's own and already escaped. */
  readonly head?: string | undefined;
  /** Markup set at the end of the body, the caller's own and already escaped. */
  readonly end?: string | undefined;
}

/** `words` escaped for an element's text or a quoted attribute. */
function escapedText(words: string): string {
  return words
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * The page as one document: the art `packages/ui/scripts/loopback-page.ts`
 * rendered from AuthPage, its words set in escaped, with its stylesheet,
 * face, and favicon inline, so it loads nothing. It draws dark, as the
 * site's own landings do (`apps/web/consent.html`).
 */
export function authPageDocument(page: AuthPageDocument): string {
  const title = escapedText(page.title);

  const action =
    page.action === undefined
      ? ""
      : AUTH_PAGE_ART.ACTION.replace(AUTH_PAGE_ART.SLOT.ACTION_HREF, () =>
          escapedText(page.action?.href ?? ""),
        ).replace(AUTH_PAGE_ART.SLOT.ACTION_LABEL, () => escapedText(page.action?.label ?? ""));

  const body = AUTH_PAGE_ART.MARKUP[page.mark][page.tone]
    .replace(AUTH_PAGE_ART.SLOT.TITLE, () => title)
    .replace(AUTH_PAGE_ART.SLOT.DESCRIPTION, () => escapedText(page.description))
    .replace(AUTH_PAGE_ART.SLOT.ACTION, () => action);

  return (
    `<!doctype html><html lang="en" data-ui-profile="web" data-ui-theme="dark"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="color-scheme" content="dark">` +
    `<link rel="icon" href="${AUTH_PAGE_ART.FAVICON}" type="image/svg+xml">` +
    (page.head ?? "") +
    `<title>${title}</title><style>${AUTH_PAGE_ART.STYLE}</style></head>` +
    `<body>${body}${page.end ?? ""}</body></html>`
  );
}
