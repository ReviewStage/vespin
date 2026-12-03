import type { LandingTone } from "@repo/features/landing-outcome";
import { LOOPBACK_PAGE_ART } from "./generated/loopback-page-art.js";

export const LOOPBACK_CONNECTION_SOURCE = {
  GOOGLE: "google",
  GITHUB: "github",
} as const;

export type LoopbackConnectionSource =
  (typeof LOOPBACK_CONNECTION_SOURCE)[keyof typeof LOOPBACK_CONNECTION_SOURCE];

interface LoopbackPage {
  tone: LandingTone;
  title: string;
  body: string;
  source?: LoopbackConnectionSource | undefined;
}

function escapedText(words: string): string {
  return words
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function markup(source: LoopbackConnectionSource | undefined, tone: LandingTone): string {
  return (
    source === undefined ? LOOPBACK_PAGE_ART.MARKUP.vespin : LOOPBACK_PAGE_ART.MARKUP[source]
  )[tone];
}

export function accountLoopbackPage(page: LoopbackPage): string {
  const title = escapedText(page.title);

  const body = markup(page.source, page.tone)
    .replace(LOOPBACK_PAGE_ART.SLOT.TITLE, () => title)
    .replace(LOOPBACK_PAGE_ART.SLOT.DESCRIPTION, () => escapedText(page.body));

  return (
    `<!doctype html><html lang="en" data-ui-profile="web" data-ui-theme="dark"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="color-scheme" content="dark">` +
    `<link rel="icon" href="${LOOPBACK_PAGE_ART.FAVICON}" type="image/svg+xml">` +
    `<title>${title}</title><style>${LOOPBACK_PAGE_ART.STYLE}</style></head>` +
    `<body>${body}</body></html>`
  );
}
