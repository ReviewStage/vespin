import { REPOSITORY_URL } from "@repo/features/desktop-download";
import { markdownTree } from "@repo/features/markdown-tree";
import {
  MARKDOWN_LOOK,
  MARKDOWN_STEP,
  type MarkdownComponents,
  type MarkdownSteps,
} from "@repo/ui/markdown";
import { MarkdownDrawn } from "@repo/ui/markdown-drawn";
import { Schema } from "effect";
import type { Heading, Nodes, PhrasingContent, RootContent } from "mdast";
import { renderToStaticMarkup } from "react-dom/server";
import { parse as parseYaml } from "yaml";
import type { Release, ReleaseImage } from "./changelog-releases";
import type { Guide, GuideQuestion } from "./guides";

export interface PolicySection {
  readonly title: string | null;
  readonly html: string;
}

export interface Policy {
  readonly title: string;
  readonly sections: readonly PolicySection[];
}

const STANDING_SECTIONS: ReadonlySet<string> = new Set(["Improvements", "Fixes", "Misc"]);

const RELEASE_HEADING = /^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/;
const PUBLIC_PREFIX = "apps/web/public";

const GUIDE_FILE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const DOCUMENT_STEPS = [MARKDOWN_STEP.HTML_PARSE];

const servedPath = (href: string) =>
  href.startsWith(`${PUBLIC_PREFIX}/`) ? href.slice(PUBLIC_PREFIX.length) : href;

const RELATIVE_LINK = /^(?![a-z][a-z0-9+.-]*:|\/|#)/i;

const repositoryFile = (href: string) =>
  RELATIVE_LINK.test(href) ? `${REPOSITORY_URL}/blob/main/${href}` : href;

function siteUrl(url: string, key: string): string {
  return key === "src" ? servedPath(url) : repositoryFile(url);
}

const RELEASE_COMPONENTS: MarkdownComponents = {
  img: ({ src, alt, title }) => (
    <a href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={alt} title={title} loading="lazy" />
    </a>
  ),
};

const INLINE_COMPONENTS: MarkdownComponents = { p: ({ children }) => <>{children}</> };

const GUIDE_LINK = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md(#.*)?$/;

interface DrawnNode {
  readonly tagName?: string;
  readonly value?: string;
  readonly properties?: { id?: unknown };
  readonly children?: readonly DrawnNode[];
}

const HTML_HREF = /\bhref\s*=\s*["']([^"']*)["']/gi;

const SUBHEADINGS: ReadonlySet<string> = new Set(["h2", "h3", "h4", "h5", "h6"]);

function drawnText(node: DrawnNode): string {
  return node.value ?? (node.children ?? []).map(drawnText).join("");
}

function headingIds() {
  return (tree: DrawnNode): void => {
    const emitted = new Set<string>();

    const visit = (node: DrawnNode): void => {
      if (node.tagName !== undefined && SUBHEADINGS.has(node.tagName) && node.properties) {
        const base = drawnText(node)
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
          .replaceAll(" ", "-");

        let id = base;

        for (let count = 1; emitted.has(id); count += 1) id = `${base}-${count}`;
        emitted.add(id);
        node.properties.id = id;
      }

      for (const child of node.children ?? []) visit(child);
    };

    visit(tree);
  };
}

const GUIDE_STEPS = [MARKDOWN_STEP.HTML_PARSE, headingIds];

function linkedGuides(markdown: string): readonly string[] {
  const slugs = (nodes: readonly Nodes[]): string[] =>
    nodes.flatMap((node) => {
      const urls =
        node.type === "link" || node.type === "definition"
          ? [node.url]
          : node.type === "html"
            ? [...node.value.matchAll(HTML_HREF)].map((match) => match[1] ?? "")
            : [];

      return [
        ...urls.flatMap((url) => GUIDE_LINK.exec(url)?.[1] ?? []),
        ...("children" in node ? slugs(node.children) : []),
      ];
    });

  return [...new Set(slugs([markdownTree(markdown)]))];
}

function guideUrl(url: string, key: string): string {
  if (key === "src") return servedPath(url);
  const link = GUIDE_LINK.exec(url);

  return link === null ? url : `/guides/${link[1]}${link[2] ?? ""}`;
}

function documentHtml(
  words: string,
  components?: MarkdownComponents,
  urlTransform: (url: string, key: string) => string = siteUrl,
  steps: MarkdownSteps = DOCUMENT_STEPS,
): string {
  return renderToStaticMarkup(
    <MarkdownDrawn
      look={MARKDOWN_LOOK.DOCUMENT}
      words={words}
      components={components}
      rehypePlugins={steps}
      urlTransform={urlTransform}
    />,
  );
}

function writtenAs(markdown: string, nodes: readonly Nodes[]): string {
  const from = nodes[0]?.position?.start.offset;
  const to = nodes.at(-1)?.position?.end.offset;

  return from === undefined || to === undefined ? "" : markdown.slice(from, to);
}

function plainText(nodes: readonly PhrasingContent[]): string {
  return nodes
    .map((node): string => {
      if (node.type === "image" || node.type === "imageReference") return "";

      if (node.type === "break") return " ";

      if ("value" in node) return node.value;

      return "children" in node ? plainText(node.children) : "";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function picturesAlone(node: RootContent): boolean {
  return (
    node.type === "paragraph" &&
    node.children.every((child) => child.type === "image" || child.type === "imageReference")
  );
}

function firstImage(nodes: readonly Nodes[]): ReleaseImage | undefined {
  for (const node of nodes) {
    if (node.type === "image") return { src: servedPath(node.url), alt: node.alt ?? "" };
    const inside = "children" in node ? firstImage(node.children) : undefined;

    if (inside !== undefined) return inside;
  }

  return undefined;
}

function releaseHighlights(body: string): Pick<Release, "headline" | "summary" | "image"> {
  const blocks = markdownTree(body).children;

  const heading = blocks.find(
    (node): node is Heading => node.type === "heading" && node.depth === 3,
  );

  const named = heading === undefined ? undefined : writtenAs(body, heading.children);
  const headline = named !== undefined && !STANDING_SECTIONS.has(named) ? named : undefined;
  const paragraph = blocks.find((node) => node.type === "paragraph" && !picturesAlone(node));
  const list = blocks.find((node) => node.type === "list");

  const opening =
    paragraph?.type === "paragraph"
      ? paragraph.children
      : list?.type === "list" && list.children[0]?.children[0]?.type === "paragraph"
        ? list.children[0].children[0].children
        : [];

  return { headline, summary: plainText(opening), image: firstImage(blocks) };
}

export function parseReleases(markdown: string): readonly Release[] {
  const sections = markdown.split(/^(?=## )/m);

  return sections.slice(1).map((section) => {
    const headingEnd = section.indexOf("\n");
    const heading = headingEnd === -1 ? section : section.slice(0, headingEnd);
    const match = RELEASE_HEADING.exec(heading.trimEnd());
    const version = match?.[1];
    const date = match?.[2];

    if (!version || !date) {
      throw new Error(`CHANGELOG.md release heading must be "## <version> — <date>": ${heading}`);
    }

    const body = headingEnd === -1 ? "" : section.slice(headingEnd + 1);

    return {
      version,
      date,
      html: documentHtml(body, RELEASE_COMPONENTS),
      ...releaseHighlights(body),
    };
  });
}

export function policyOf(markdown: string): Policy {
  let title: string | null = null;
  const sections: { title: string | null; blocks: RootContent[] }[] = [{ title: null, blocks: [] }];

  for (const node of markdownTree(markdown).children) {
    if (node.type === "heading" && node.depth === 1)
      title = documentHtml(writtenAs(markdown, node.children), INLINE_COMPONENTS);
    else if (node.type === "heading" && node.depth === 2)
      sections.push({
        title: documentHtml(writtenAs(markdown, node.children), INLINE_COMPONENTS),
        blocks: [],
      });
    else sections.at(-1)?.blocks.push(node);
  }

  if (title === null) throw new Error("PRIVACY.md has no `#` title");

  return {
    title,
    sections: sections.flatMap((section) =>
      section.title !== null || section.blocks.length > 0
        ? [{ title: section.title, html: documentHtml(writtenAs(markdown, section.blocks)) }]
        : [],
    ),
  };
}

export interface GuideSource {
  readonly guide: Guide;
  readonly draft: boolean;
  readonly links: readonly string[];
}

const GUIDE_WORDS = Schema.String.check(Schema.isPattern(/\S/));

function blockText(nodes: readonly Nodes[]): string {
  return nodes
    .flatMap((node): string[] => {
      const words =
        node.type === "paragraph" || node.type === "heading" || node.type === "tableCell"
          ? plainText(node.children)
          : node.type === "code" || node.type === "html"
            ? node.value
            : "children" in node
              ? blockText(node.children)
              : "";

      return words === "" ? [] : [words];
    })
    .join(" ");
}

const GUIDE_QUESTION = Schema.Struct({ q: GUIDE_WORDS, a: GUIDE_WORDS });

const calendarDay = (day: string) => new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);

const GUIDE_DAY = Schema.String.check(
  Schema.isPattern(DAY),
  Schema.makeFilter((day: string) => calendarDay(day)),
);

const GUIDE_FRONT_MATTER = Schema.Struct({
  title: GUIDE_WORDS,
  description: GUIDE_WORDS,
  published: GUIDE_DAY,
  updated: GUIDE_DAY,
  related: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  faq: Schema.Array(GUIDE_QUESTION).check(Schema.isMinLength(1)),
  draft: Schema.optionalKey(Schema.Boolean),
});

const decodeFrontMatter = Schema.decodeUnknownSync(GUIDE_FRONT_MATTER, {
  onExcessProperty: "error",
});

function questionOf(entry: typeof GUIDE_QUESTION.Type): GuideQuestion {
  const answer = entry.a.trim();

  const text = blockText(markdownTree(answer).children);

  return {
    question: entry.q.trim(),
    answer,
    html: documentHtml(answer, undefined, guideUrl, GUIDE_STEPS),
    text,
  };
}

function frontMatterOf(file: string, yaml: string): typeof GUIDE_FRONT_MATTER.Type {
  try {
    return decodeFrontMatter(parseYaml(yaml));
  } catch (error) {
    throw new Error(`guides/${file}: the front matter breaks guides/README.md's format: ${error}`);
  }
}

export function parseGuide(file: string, markdown: string): GuideSource {
  const slug = GUIDE_FILE.exec(file)?.[1];

  if (slug === undefined)
    throw new Error(
      `guides/${file}: a guide's file is named <slug>.md, in lower-case words and hyphens`,
    );
  const match = FRONT_MATTER.exec(markdown);

  if (match === null)
    throw new Error(`guides/${file}: a guide opens on front matter between --- lines`);
  const front = frontMatterOf(file, match[1] ?? "");

  if (front.updated < front.published)
    throw new Error(`guides/${file}: \`updated\` is before \`published\``);
  const body = markdown.slice(match[0].length).trim();

  if (body === "") throw new Error(`guides/${file}: the guide has no words under its front matter`);

  if (markdownTree(body).children.some((node) => node.type === "heading" && node.depth === 1))
    throw new Error(`guides/${file}: the page sets the title, so the body has no \`#\` heading`);

  return {
    draft: front.draft === true,
    links: linkedGuides([body, ...front.faq.map((entry) => entry.a)].join("\n\n")),
    guide: {
      slug,
      title: front.title.trim(),
      description: front.description.trim(),
      published: front.published,
      updated: front.updated,
      related: front.related ?? [],
      html: documentHtml(body, RELEASE_COMPONENTS, guideUrl, GUIDE_STEPS),
      markdown: body,
      faq: front.faq.map(questionOf),
    },
  };
}

export function parseGuides(
  files: readonly { readonly file: string; readonly words: string }[],
  drafts: boolean,
): readonly Guide[] {
  const sources = files.flatMap(({ file, words }) => {
    const source = parseGuide(file, words);

    return drafts || !source.draft ? [source] : [];
  });

  const guides = sources.map((source) => source.guide);
  const slugs = new Set(guides.map((guide) => guide.slug));

  for (const { guide, links } of sources) {
    const missing = guide.related.filter((slug) => !slugs.has(slug) || slug === guide.slug);

    if (missing.length > 0)
      throw new Error(
        `guides/${guide.slug}.md: \`related\` names no other guide: ${missing.join(", ")}`,
      );
    const unlinked = links.filter((slug) => !slugs.has(slug));

    if (unlinked.length > 0)
      throw new Error(
        `guides/${guide.slug}.md: links to a guide this build doesn't publish: ${unlinked.join(", ")}`,
      );
  }

  return guides;
}
