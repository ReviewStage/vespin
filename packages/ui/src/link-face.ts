import { TEXT_LINK_MARK_CLASS } from "./components/text-link/text-link.js";
import { TEXT_LINK_LOOK } from "./components/text-link/text-link-look.js";

export const TEXT_LINK_MARK_ATTRIBUTES = {
  class: TEXT_LINK_MARK_CLASS,
  "data-look": TEXT_LINK_LOOK.UNDERLINED,
} as const;

const INERT_LINK_MARK_ATTRIBUTES = {
  class: "text-inherit no-underline cursor-text",
} as const;

export interface LinkFace {
  readonly words: string;
  readonly bare: boolean;
}

const WEB_SCHEME = /^https?:\/\//iu;

export function linkMarkAttributes(
  href: string,
): typeof TEXT_LINK_MARK_ATTRIBUTES | typeof INERT_LINK_MARK_ATTRIBUTES {
  return WEB_SCHEME.test(href) ? TEXT_LINK_MARK_ATTRIBUTES : INERT_LINK_MARK_ATTRIBUTES;
}

function bareAddress(address: string): string {
  return address.trim().replace(WEB_SCHEME, "").replace(/\/$/u, "");
}

function bareUrl(href: string): string | undefined {
  if (!WEB_SCHEME.test(href) || !URL.canParse(href)) return undefined;
  const bare = bareAddress(href);

  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}

function saysOwnAddress(href: string, words: string): boolean {
  return bareAddress(words) === bareAddress(href);
}

export function linkFace(href: string, words: string): LinkFace {
  const bare = saysOwnAddress(href, words) ? bareUrl(href) : undefined;

  return bare === undefined ? { words, bare: false } : { words: bare, bare: true };
}

export interface SaidSpan {
  readonly start: number;
  readonly end: number;
}

export function saidSpanOf(href: string, words: string): SaidSpan | undefined {
  if (bareUrl(href) === undefined || !saysOwnAddress(href, words)) return undefined;
  const start = WEB_SCHEME.exec(words)?.[0].length ?? 0;
  const end = words.endsWith("/") && words.length - 1 > start ? words.length - 1 : words.length;

  return { start, end };
}
