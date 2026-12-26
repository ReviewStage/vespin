import { fromHtml } from "hast-util-from-html";
import {
  type HtmlNode,
  pictureFor,
  selfLinkedPicture,
  THEME_ONLY,
  textOf,
  themedImages,
} from "./github-html.js";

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
