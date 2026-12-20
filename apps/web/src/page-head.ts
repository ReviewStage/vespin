import { escapeHtml, escapeHtmlText } from "@repo/features/text-escape";
import type { PageHead } from "./changelog-releases";

export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

function withMeta(
  html: string,
  attribute: "name" | "property",
  key: string,
  content: string,
): string {
  const tag = new RegExp(
    `(<meta\\s+${attribute}="${key.replaceAll(".", "\\.")}"\\s+content=")[^"]*(")`,
  );

  if (!tag.test(html)) throw new Error(`the page template has no <meta ${attribute}="${key}">`);

  return html.replace(
    tag,
    (_, open: string, close: string) => `${open}${escapeHtml(content)}${close}`,
  );
}

function withoutMeta(html: string, attribute: "name" | "property", key: string): string {
  const tag = new RegExp(
    `[ \\t]*<meta\\s+${attribute}="${key.replaceAll(".", "\\.")}"\\s+content="[^"]*"\\s*/?>\\n?`,
  );

  return html.replace(tag, "");
}

function withCanonical(html: string, url: string): string {
  const tag = /(<link\s+rel="canonical"\s+href=")[^"]*(")/;

  if (!tag.test(html)) throw new Error('the page template has no <link rel="canonical">');

  return html.replace(tag, (_, open: string, close: string) => `${open}${escapeHtml(url)}${close}`);
}

function withHeadAdditions(html: string, head: PageHead): string {
  return withHeadTags(html, [
    ...(head.markdown === undefined
      ? []
      : [`<link rel="alternate" type="text/markdown" href="${escapeHtml(head.markdown)}" />`]),
    ...structuredDataTags(head.structuredData ?? []),
  ]);
}

function structuredDataTags(structuredData: readonly string[]): readonly string[] {
  return structuredData.map((json) => `<script type="application/ld+json">${json}</script>`);
}

export function withStructuredData(html: string, structuredData: readonly string[]): string {
  return withHeadTags(html, structuredDataTags(structuredData));
}

function withHeadTags(html: string, additions: readonly string[]): string {
  if (additions.length === 0) return html;

  if (!html.includes("</head>")) throw new Error("the page template has no </head>");

  return html.replace("</head>", () => `${additions.join("\n")}\n</head>`);
}

export function withPageHead(
  html: string,
  head: PageHead,
  imageSize: ImageSize | undefined,
): string {
  const title = /<title>[^<]*<\/title>/;

  if (!title.test(html)) throw new Error("the page template has no <title>");
  let rewritten = html.replace(title, () => `<title>${escapeHtmlText(head.title)}</title>`);
  rewritten = withMeta(rewritten, "name", "description", head.description);
  rewritten = withMeta(rewritten, "property", "og:title", head.title);
  rewritten = withMeta(rewritten, "name", "twitter:title", head.title);
  rewritten = withMeta(rewritten, "property", "og:description", head.description);
  rewritten = withMeta(rewritten, "name", "twitter:description", head.description);
  rewritten = withMeta(rewritten, "property", "og:url", head.url);
  rewritten = withCanonical(rewritten, head.url);
  rewritten = withHeadAdditions(rewritten, head);

  if (head.image === undefined) return rewritten;
  const imageUrl = new URL(head.image.src, head.url).href;
  rewritten = withMeta(rewritten, "property", "og:image", imageUrl);
  rewritten = withMeta(rewritten, "name", "twitter:image", imageUrl);
  rewritten = withMeta(rewritten, "property", "og:image:alt", head.image.alt);
  rewritten = withMeta(rewritten, "name", "twitter:image:alt", head.image.alt);

  if (imageSize === undefined) {
    rewritten = withoutMeta(rewritten, "property", "og:image:width");
    rewritten = withoutMeta(rewritten, "property", "og:image:height");

    return withoutMeta(rewritten, "property", "og:image:type");
  }

  rewritten = withMeta(rewritten, "property", "og:image:width", String(imageSize.width));

  return withMeta(rewritten, "property", "og:image:height", String(imageSize.height));
}
