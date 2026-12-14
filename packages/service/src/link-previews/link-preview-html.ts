import { LINK_PREVIEW_BOUNDS } from "@repo/features/link-preview-wire";
import { webPageAddressOf } from "./link-address.js";

export interface PageHead {
  readonly title?: string;
  readonly description?: string;
  readonly siteName?: string;
  readonly iconUrls: readonly string[];
  readonly imageUrl?: string;
}

export const HEAD_MAX_BYTES = 512_000;

const HEAD_END = /<\/head\s*>|<body[\s>]/iu;

const HEAD_TAG = /<(meta|link|title)\b([^>]*)>/giu;

const TITLE = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/iu;

const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/gu;

const META_CHARSET = /<meta\b[^>]*charset\s*=\s*["']?\s*([\w-]+)/iu;

const SAYS = {
  TITLE: ["og:title", "twitter:title"],
  DESCRIPTION: ["og:description", "twitter:description", "description"],
  SITE_NAME: ["og:site_name"],
  IMAGE: ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"],
} as const;

const ICON_REL_RANKS: ReadonlyMap<string, number> = new Map([
  ["icon", 0],
  ["apple-touch-icon", 1],
]);

const DEFAULT_ICON_PATH = "/favicon.ico";

const MAX_ICON_CANDIDATES = 3;

const VECTOR_ICON_TYPE = "image/svg+xml";

const VECTOR_ICON_PATH = /\.svgz?$/iu;

interface IconLink {
  readonly rank: number;
  readonly href: string;
}

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["ndash", "–"],
  ["mdash", "—"],
  ["hellip", "…"],
  ["laquo", "«"],
  ["raquo", "»"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["copy", "©"],
  ["reg", "®"],
  ["trade", "™"],
]);

const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/giu;

const FOLD = "…";

function unescaped(words: string): string {
  return words.replace(ENTITY, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const point = Number.parseInt(body.slice(2), 16);

      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : whole;
    }

    if (body.startsWith("#")) {
      const point = Number.parseInt(body.slice(1), 10);

      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : whole;
    }

    return NAMED_ENTITIES.get(body.toLowerCase()) ?? whole;
  });
}

function spoken(words: string | undefined, max: number): string | undefined {
  if (words === undefined) return undefined;

  const said = unescaped(words)
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();

  if (said === "") return undefined;

  return said.length <= max ? said : `${said.slice(0, max - 1)}${FOLD}`;
}

function attributesOf(tag: string): ReadonlyMap<string, string> {
  const attributes = new Map<string, string>();

  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase();

    if (name === undefined || attributes.has(name)) continue;
    attributes.set(name, unescaped(match[2] ?? match[3] ?? match[4] ?? ""));
  }

  return attributes;
}

function headOf(html: string): string {
  const end = HEAD_END.exec(html);

  return end === null ? html : html.slice(0, end.index);
}

export function charsetOf(headBytes: Uint8Array): string | undefined {
  const latin = new TextDecoder("latin1").decode(headBytes);

  return META_CHARSET.exec(headOf(latin))?.[1]?.toLowerCase();
}

function absolute(address: string | undefined, page: URL): string | undefined {
  if (address === undefined) return undefined;
  const spelled = address.trim();

  if (spelled === "" || !URL.canParse(spelled, page)) return undefined;

  return webPageAddressOf(new URL(spelled, page).href)?.href;
}

function iconRankOf(attributes: ReadonlyMap<string, string>): number | undefined {
  if (attributes.get("type")?.trim().toLowerCase() === VECTOR_ICON_TYPE) return undefined;
  const rels = attributes.get("rel")?.toLowerCase().split(/\s+/u) ?? [];

  const ranks = rels.flatMap((rel) => {
    const rank = ICON_REL_RANKS.get(rel);

    return rank === undefined ? [] : [rank];
  });

  return ranks.length === 0 ? undefined : Math.min(...ranks);
}

function iconUrlsOf(icons: readonly IconLink[], page: URL): readonly string[] {
  const ranked = icons.toSorted((one, other) => one.rank - other.rank).map((icon) => icon.href);
  const urls = new Set<string>();

  for (const href of [...ranked, DEFAULT_ICON_PATH]) {
    const url = absolute(href, page);

    if (url !== undefined && !VECTOR_ICON_PATH.test(new URL(url).pathname)) urls.add(url);
  }

  return [...urls].slice(0, MAX_ICON_CANDIDATES);
}

export function pageHeadOf(html: string, page: URL): PageHead {
  const head = headOf(html);
  const meta = new Map<string, string>();
  const icons: IconLink[] = [];

  for (const match of head.matchAll(HEAD_TAG)) {
    const tag = match[1]?.toLowerCase();
    const attributes = attributesOf(match[2] ?? "");

    if (tag === "meta") {
      const key = (attributes.get("property") ?? attributes.get("name"))?.toLowerCase();
      const content = attributes.get("content");

      if (key !== undefined && content !== undefined && !meta.has(key)) meta.set(key, content);
    } else if (tag === "link") {
      const rank = iconRankOf(attributes);
      const href = attributes.get("href");

      if (rank !== undefined && href !== undefined) icons.push({ rank, href });
    }
  }

  const first = (keys: readonly string[], from: ReadonlyMap<string, string>) =>
    keys.map((key) => from.get(key)).find((value) => value !== undefined && value.trim() !== "");

  const title = spoken(
    first(SAYS.TITLE, meta) ?? TITLE.exec(head)?.[1],
    LINK_PREVIEW_BOUNDS.MAX_TITLE_CHARS,
  );

  const description = spoken(
    first(SAYS.DESCRIPTION, meta),
    LINK_PREVIEW_BOUNDS.MAX_DESCRIPTION_CHARS,
  );

  const siteName = spoken(first(SAYS.SITE_NAME, meta), LINK_PREVIEW_BOUNDS.MAX_SITE_NAME_CHARS);
  const iconUrls = iconUrlsOf(icons, page);
  const imageUrl = absolute(first(SAYS.IMAGE, meta), page);

  return {
    ...(title === undefined ? undefined : { title }),
    ...(description === undefined ? undefined : { description }),
    ...(siteName === undefined ? undefined : { siteName }),
    iconUrls,
    ...(imageUrl === undefined ? undefined : { imageUrl }),
  };
}
