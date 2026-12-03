import { SUGGESTED_CHANGE_LANGUAGE } from "@repo/features/code-fence";
import { githubImageOf } from "@repo/features/github-image";
import { fromHtml } from "hast-util-from-html";

type PropertyValue = string | number | boolean | readonly (string | number)[] | null | undefined;

interface HtmlNode {
  type: string;
  tagName?: string;
  properties?: Record<string, PropertyValue>;
  children?: HtmlNode[];
  value?: string;
}

interface MarkdownRoot {
  children: unknown[];
}

const HIGHLIGHT_LANGUAGE = /^highlight-(?:source|text)-(.+)$/u;

function classesOf(node: HtmlNode): readonly string[] {
  const named = node.properties?.className;

  return Array.isArray(named) ? named.map(String) : [];
}

function textOf(node: HtmlNode): string {
  if (node.type === "text") return node.value ?? "";

  return (node.children ?? []).map(textOf).join("");
}

function fenced(language: string, code: string): HtmlNode {
  return {
    type: "element",
    tagName: "pre",
    properties: {},
    children: [
      {
        type: "element",
        tagName: "code",
        properties: { className: [`language-${language}`] },
        children: [{ type: "text", value: code }],
      },
    ],
  };
}

const THEME_ONLY = {
  DARK: "#gh-dark-mode-only",
  LIGHT: "#gh-light-mode-only",
} as const;

const SOURCE_THEME = /prefers-color-scheme:\s*(dark|light)/u;

function isTag(node: HtmlNode, tagName: string): boolean {
  return node.type === "element" && node.tagName === tagName;
}

function sourceFor(sources: readonly HtmlNode[], theme: string): string | undefined {
  const source = sources.find(
    (each) => SOURCE_THEME.exec(String(each.properties?.media ?? ""))?.[1] === theme,
  );

  const set = source?.properties?.srcSet;
  const first = Array.isArray(set) ? set[0] : set;

  const address =
    String(first ?? "")
      .trim()
      .split(/\s+/u)[0] ?? "";

  return address === "" ? undefined : address;
}

function themeOnly(image: HtmlNode, address: string, mark: string): HtmlNode {
  const bare = address.split("#")[0] ?? address;

  return { ...image, properties: { ...image.properties, src: `${bare}${mark}` } };
}

function themedImages(picture: HtmlNode): HtmlNode[] {
  const children = picture.children ?? [];
  const sources = children.filter((child) => isTag(child, "source"));
  const kept = children.filter((child) => !isTag(child, "source"));
  const image = kept.find((child) => isTag(child, "img"));

  if (image === undefined) return kept;
  const own = String(image.properties?.src ?? "");
  const light = sourceFor(sources, "light") ?? own;
  const dark = sourceFor(sources, "dark") ?? own;

  if (light === dark) return kept;

  return kept.flatMap((child) =>
    child === image
      ? [themeOnly(image, light, THEME_ONLY.LIGHT), themeOnly(image, dark, THEME_ONLY.DARK)]
      : [child],
  );
}

export function pictureFor(src: string, dark: boolean): string | undefined {
  const [own, other] = dark
    ? [THEME_ONLY.DARK, THEME_ONLY.LIGHT]
    : [THEME_ONLY.LIGHT, THEME_ONLY.DARK];

  if (src.endsWith(other)) return undefined;

  return src.endsWith(own) ? src.slice(0, -own.length) : src;
}

const SUGGESTION_BLOB = "js-suggested-changes-blob";

const SUGGESTION_ROW = [
  ["blob-code-deletion", "-"],
  ["blob-code-addition", "+"],
] as const;

const ALERT_CLASS = /^markdown-alert-(note|tip|important|warning|caution)$/u;

const ALERT_TITLE_CLASS = "markdown-alert-title";

function alertQuote(box: HtmlNode, kind: string): HtmlNode {
  const words = (box.children ?? []).filter(
    (child) => !(child.type === "element" && classesOf(child).includes(ALERT_TITLE_CLASS)),
  );

  const marker: HtmlNode = {
    type: "element",
    tagName: "p",
    properties: {},
    children: [{ type: "text", value: `[!${kind.toUpperCase()}]` }],
  };

  return {
    type: "element",
    tagName: "blockquote",
    properties: {},
    children: [marker, ...redressChildren(words)],
  };
}

function elementsOf(node: HtmlNode): readonly HtmlNode[] {
  if (node.type !== "element") return [];

  return [node, ...(node.children ?? []).flatMap(elementsOf)];
}

function suggestion(blob: HtmlNode): HtmlNode {
  const lines = elementsOf(blob).flatMap((cell) => {
    if (cell.tagName !== "td") return [];
    const classes = classesOf(cell);
    const mark = SUGGESTION_ROW.find(([name]) => classes.includes(name))?.[1];

    return mark === undefined ? [] : [`${mark}${textOf(cell)}`];
  });

  return fenced(SUGGESTED_CHANGE_LANGUAGE, lines.join("\n"));
}

function linksToPicture(href: string, src: string): boolean {
  return href !== "" && (href === src || githubImageOf(href) !== undefined);
}

function blank(node: HtmlNode): boolean {
  return node.type === "text" && (node.value ?? "").trim() === "";
}

function selfLinkedPicture(link: HtmlNode): HtmlNode | undefined {
  const held = (link.children ?? []).filter((child) => !blank(child));
  const picture = held[0];

  if (held.length !== 1 || picture?.type !== "element" || picture.tagName !== "img") {
    return undefined;
  }

  const href = String(link.properties?.href ?? "");

  return linksToPicture(href, String(picture.properties?.src ?? "")) ? picture : undefined;
}

export const INLINE_PICTURE = "dataInlinePicture";

const PHRASING_TAGS: ReadonlySet<string> = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "br",
  "cite",
  "code",
  "del",
  "dfn",
  "em",
  "g-emoji",
  "i",
  "img",
  "ins",
  "kbd",
  "mark",
  "picture",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "u",
  "var",
]);

type Line = { line: HtmlNode[]; blocks: HtmlNode[] };

function lineOf(block: HtmlNode): Line {
  const line: HtmlNode[] = [];
  const blocks: HtmlNode[] = [];

  for (const child of block.children ?? []) {
    if (child.type === "element" && !PHRASING_TAGS.has(child.tagName ?? "")) {
      blocks.push(child);
      continue;
    }

    line.push(child);
    const held = lineOf(child);
    line.push(...held.line);
    blocks.push(...held.blocks);
  }

  return { line, blocks };
}

function markInlinePictures(block: HtmlNode): void {
  const { line, blocks } = lineOf(block);
  const worded = line.some((node) => node.type === "text" && !blank(node));

  for (const node of line) {
    if (worded && node.type === "element" && node.tagName === "img") {
      node.properties = { ...node.properties, [INLINE_PICTURE]: true };
    }
  }

  for (const nested of blocks) markInlinePictures(nested);
}

function redressed(node: HtmlNode): readonly HtmlNode[] {
  if (node.type !== "element") return [node];

  if (node.tagName === "source") return [];

  if (node.tagName === "picture") {
    node.children = redressChildren(themedImages(node));

    return [node];
  }

  const picture = node.tagName === "a" ? selfLinkedPicture(node) : undefined;

  if (picture !== undefined) return [picture];
  const classes = classesOf(node);

  if (node.tagName === "div" && classes.includes(SUGGESTION_BLOB)) return [suggestion(node)];

  const alert =
    node.tagName === "div"
      ? classes.map((each) => ALERT_CLASS.exec(each)?.[1]).find(Boolean)
      : undefined;

  if (alert !== undefined) return [alertQuote(node, alert)];
  const named = node.tagName === "pre" ? node.properties?.lang : undefined;

  if (named !== undefined && named !== null) return [fenced(String(named), textOf(node))];
  const highlighted = classes.map((each) => HIGHLIGHT_LANGUAGE.exec(each)?.[1]).find(Boolean);

  if (node.tagName === "div" && highlighted !== undefined)
    return [fenced(highlighted, textOf(node))];
  node.children = redressChildren(node.children ?? []);

  return [node];
}

function redressChildren(children: readonly HtmlNode[]): HtmlNode[] {
  return children.flatMap(redressed);
}

function renderingTree(html: string): HtmlNode {
  return fromHtml(html, { fragment: true });
}

export interface RenderingPicture {
  readonly src: string;
  readonly original: string;
  readonly alt: string;
}

function picturesUnder(
  node: HtmlNode,
  link: HtmlNode | undefined,
  dark: boolean,
): readonly RenderingPicture[] {
  if (node.type !== "element" && node.type !== "root") return [];
  const within = node.tagName === "a" ? node : link;
  const children = node.tagName === "picture" ? themedImages(node) : (node.children ?? []);

  return children.flatMap((child) => {
    if (child.type !== "element" || child.tagName !== "img") {
      return picturesUnder(child, within, dark);
    }

    const src = pictureFor(String(child.properties?.src ?? ""), dark);

    if (src === undefined) return [];
    const alt = String(child.properties?.alt ?? "");

    if (within === undefined) return [{ src, original: src, alt }];

    if (within !== node || selfLinkedPicture(node) !== child) return [];

    return [{ src, original: String(node.properties?.href ?? ""), alt }];
  });
}

export function renderingText(html: string): string {
  return textOf(renderingTree(html));
}

export function renderingPictures(html: string, dark: boolean): readonly RenderingPicture[] {
  return picturesUnder(renderingTree(html), undefined, dark);
}

function withoutThemeMark(src: string): string {
  const mark = Object.values(THEME_ONLY).find((each) => src.endsWith(each));

  return mark === undefined ? src : src.slice(0, -mark.length);
}

function addressesUnder(node: HtmlNode, into: Map<string, string>): void {
  const written = node.properties?.dataCanonicalSrc;
  const read = node.properties?.src ?? node.properties?.srcSet;

  if (written !== undefined && written !== null && read !== undefined && read !== null) {
    into.set(withoutThemeMark(String(written)), String(read));
  }

  for (const child of node.children ?? []) addressesUnder(child, into);
}

export function renderedAddresses(html: string): ReadonlyMap<string, string> {
  const addresses = new Map<string, string>();
  addressesUnder(renderingTree(html), addresses);

  return addresses;
}

export function wholeRendering(): (tree: MarkdownRoot, file: { value: unknown }) => void {
  return (tree, file) => {
    tree.children = [{ type: "html", value: String(file.value) }];
  };
}

export function githubRedress(): (tree: HtmlNode) => void {
  return (tree) => {
    tree.children = redressChildren(tree.children ?? []);
  };
}

export function inlinePictures(): (tree: HtmlNode) => void {
  return (tree) => markInlinePictures(tree);
}
