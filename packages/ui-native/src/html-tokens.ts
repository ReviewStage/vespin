export const HTML_TOKEN = {
  OPEN: "open",
  CLOSE: "close",
  TEXT: "text",
} as const;

export type HtmlToken =
  | {
      readonly kind: typeof HTML_TOKEN.OPEN;
      readonly name: string;
      readonly attributes: ReadonlyMap<string, string>;
      readonly alone: boolean;
    }
  | { readonly kind: typeof HTML_TOKEN.CLOSE; readonly name: string }
  | { readonly kind: typeof HTML_TOKEN.TEXT; readonly text: string };

const VOID_TAGS: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

const TAG_NAME = /^[a-zA-Z][\w:-]*/u;

const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu;

const MAX_TAG_CHARS = 4_096;

const NAMED_REFERENCE: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", "\u00a0"],
  ["middot", "·"],
  ["mdash", "—"],
  ["ndash", "–"],
  ["hellip", "…"],
]);

const REFERENCE = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z]+));/gu;

const MAX_CODE_POINT = 0x10ffff;

function codePointWords(written: string, point: number): string {
  return point > 0 && point <= MAX_CODE_POINT ? String.fromCodePoint(point) : written;
}

export function htmlWords(words: string): string {
  return words.replace(REFERENCE, (written, decimal?: string, hex?: string, name?: string) => {
    if (decimal !== undefined) return codePointWords(written, Number.parseInt(decimal, 10));

    if (hex !== undefined) return codePointWords(written, Number.parseInt(hex, 16));

    return NAMED_REFERENCE.get(name ?? "") ?? written;
  });
}

function attributesOf(written: string): ReadonlyMap<string, string> {
  const attributes = new Map<string, string>();

  for (const [, name = "", double, single, bare] of written.matchAll(ATTRIBUTE)) {
    attributes.set(name.toLowerCase(), htmlWords(double ?? single ?? bare ?? ""));
  }

  return attributes;
}

function tagToken(body: string): HtmlToken | undefined {
  const closing = body.startsWith("/");
  const rest = closing ? body.slice(1) : body;
  const [tag] = TAG_NAME.exec(rest) ?? [];

  if (tag === undefined) return undefined;
  const name = tag.toLowerCase();

  if (closing) return { kind: HTML_TOKEN.CLOSE, name };
  const attributes = rest.slice(tag.length);

  return {
    kind: HTML_TOKEN.OPEN,
    name,
    attributes: attributesOf(attributes),
    alone: attributes.trimEnd().endsWith("/") || VOID_TAGS.has(name),
  };
}

function commentEnd(html: string, at: number): number | undefined {
  const end = html.indexOf("-->", at + 4);

  return end === -1 ? undefined : end + 3;
}

function tagEnd(html: string, at: number): number | undefined {
  const last = Math.min(html.length, at + MAX_TAG_CHARS);
  let quote: string | undefined;
  let afterEquals = false;

  for (let place = at + 1; place < last; place += 1) {
    const character = html[place] ?? "";

    if (quote !== undefined) {
      if (character === quote) quote = undefined;
    } else if (character === ">") {
      return place + 1;
    } else if ((character === '"' || character === "'") && afterEquals) {
      quote = character;
    }

    if (quote === undefined && !/\s/u.test(character)) afterEquals = character === "=";
  }

  return undefined;
}

export function htmlTokens(html: string): readonly HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let words = 0;
  let at = html.indexOf("<");

  const wordsUntil = (until: number) => {
    if (until > words) {
      tokens.push({ kind: HTML_TOKEN.TEXT, text: htmlWords(html.slice(words, until)) });
    }
  };

  while (at !== -1) {
    const next = html[at + 1] ?? "";
    const comment = html.startsWith("<!--", at);

    if (!comment && next !== "!" && next !== "?" && next !== "/" && !/[a-zA-Z]/u.test(next)) {
      at = html.indexOf("<", at + 1);
      continue;
    }

    wordsUntil(at);
    const end = comment ? commentEnd(html, at) : tagEnd(html, at);

    if (end === undefined) return tokens;

    const token =
      comment || next === "!" || next === "?" ? undefined : tagToken(html.slice(at + 1, end - 1));

    if (token !== undefined) tokens.push(token);
    words = end;
    at = html.indexOf("<", end);
  }

  wordsUntil(html.length);

  return tokens;
}
