import { LINK_ORIGIN } from "@repo/features/link-home";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { PageHead } from "./changelog-releases";

export const GUIDES_PATH = "/guides";

export const LLMS_TEXT_FILE = "llms.txt";

const RELATED_FALLBACK_COUNT = 3;

const LLMS_SUMMARY =
  "An open-source Slack-style workspace for cloud and local coding agents, with long-lived manager bots, agents that talk to each other, and a decision inbox. Orchestrate Claude Code, Codex, and Antigravity in cloud sandboxes or on your own machines with your own subscriptions, from Mac, web, and iOS.";

export const GUIDE_FAQ_HEADING = "Frequently asked questions";

const INDEX_TITLE = "Guides";

export const INDEX_DESCRIPTION = "Guides to running coding agents in parallel.";

const GUIDE_PATH = /^\/guides\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export const GUIDE_VIEW = {
  INDEX: "index",
  GUIDE: "guide",
} as const;

export interface GuideQuestion {
  readonly question: string;
  readonly answer: string;
  readonly html: string;
  readonly text: string;
}

export interface Guide {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly published: string;
  readonly updated: string;
  readonly related: readonly string[];
  readonly html: string;
  readonly markdown: string;
  readonly faq: readonly GuideQuestion[];
}

export type GuideView =
  | { readonly kind: typeof GUIDE_VIEW.INDEX; readonly guides: readonly Guide[] }
  | {
      readonly kind: typeof GUIDE_VIEW.GUIDE;
      readonly guide: Guide;
      readonly related: readonly Guide[];
    };

export interface GuideRoute {
  readonly path: string;
  readonly file: string;
  readonly view: GuideView;
  readonly head: PageHead;
  readonly updated: string | undefined;
}

export interface GuideText {
  readonly file: string;
  readonly text: string;
}

export function guidePath(slug: string): string {
  return `${GUIDES_PATH}/${slug}`;
}

function guideMarkdownPath(slug: string): string {
  return `${guidePath(slug)}.md`;
}

function guidesInOrder(guides: readonly Guide[]): readonly Guide[] {
  return [...guides].sort(
    (a, b) => b.published.localeCompare(a.published) || a.title.localeCompare(b.title),
  );
}

function relatedOf(guides: readonly Guide[], guide: Guide): readonly Guide[] {
  if (guide.related.length > 0)
    return guide.related.flatMap((slug) => guides.filter((other) => other.slug === slug));

  return [...guides]
    .filter((other) => other.slug !== guide.slug)
    .sort((a, b) => b.updated.localeCompare(a.updated) || a.title.localeCompare(b.title))
    .slice(0, RELATED_FALLBACK_COUNT);
}

function guideView(guides: readonly Guide[], guide: Guide): GuideView {
  return { kind: GUIDE_VIEW.GUIDE, guide, related: relatedOf(guides, guide) };
}

export function guideViewForPath(
  guides: readonly Guide[],
  pathname: string,
): GuideView | undefined {
  const path = pathname.replace(/\/+$/, "").replace(/\.html$/, "");

  if (path === GUIDES_PATH) return { kind: GUIDE_VIEW.INDEX, guides: guidesInOrder(guides) };
  const slug = GUIDE_PATH.exec(path)?.[1];
  const guide = guides.find((each) => each.slug === slug);

  return guide === undefined ? undefined : guideView(guides, guide);
}

const scriptSafe = (json: string) => json.replaceAll("<", "\\u003c");

function guideStructuredData(guide: Guide): readonly string[] {
  const url = `${LINK_ORIGIN}${guidePath(guide.slug)}`;

  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.published,
    dateModified: guide.updated,
    url,
    mainEntityOfPage: url,
    publisher: { "@type": "Organization", name: PRODUCT_NAME, url: LINK_ORIGIN },
  };

  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: guide.faq.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.text },
    })),
  };

  return [article, ...(guide.faq.length > 0 ? [faq] : [])].map((data) =>
    scriptSafe(JSON.stringify(data)),
  );
}

function guideHead(guide: Guide): PageHead {
  return {
    title: `${guide.title} — ${PRODUCT_NAME}`,
    description: guide.description,
    url: `${LINK_ORIGIN}${guidePath(guide.slug)}`,
    image: undefined,
    markdown: guideMarkdownPath(guide.slug),
    structuredData: guideStructuredData(guide),
  };
}

export function guideRoutes(guides: readonly Guide[]): readonly GuideRoute[] {
  const index: GuideRoute = {
    path: GUIDES_PATH,
    file: "guides.html",
    view: { kind: GUIDE_VIEW.INDEX, guides: guidesInOrder(guides) },
    head: {
      title: `${INDEX_TITLE} — ${PRODUCT_NAME}`,
      description: INDEX_DESCRIPTION,
      url: `${LINK_ORIGIN}${GUIDES_PATH}`,
      image: undefined,
    },
    updated: undefined,
  };

  const pages = guidesInOrder(guides).map(
    (guide): GuideRoute => ({
      path: guidePath(guide.slug),
      file: `guides/${guide.slug}.html`,
      view: guideView(guides, guide),
      head: guideHead(guide),
      updated: guide.updated,
    }),
  );

  return [index, ...pages];
}

export function guideMarkdown(guide: Guide): GuideText {
  const text = [
    `# ${guide.title}`,
    "",
    `> ${guide.description}`,
    "",
    `Published ${guide.published}. Updated ${guide.updated}. Read it on the web at ${LINK_ORIGIN}${guidePath(guide.slug)}.`,
    "",
    guide.markdown.trim(),
    ...(guide.faq.length > 0 ? ["", `## ${GUIDE_FAQ_HEADING}`] : []),
    ...guide.faq.flatMap((entry) => ["", `### ${entry.question}`, "", entry.answer.trim()]),
    "",
  ].join("\n");

  return { file: guideMarkdownPath(guide.slug).slice(1), text };
}

const llmsLink = (title: string, url: string, about: string) => `- [${title}](${url}): ${about}`;

export function llmsText(guides: readonly Guide[]): string {
  const listed = guidesInOrder(guides).map((guide) =>
    llmsLink(guide.title, `${LINK_ORIGIN}${guideMarkdownPath(guide.slug)}`, guide.description),
  );

  return [
    `# ${PRODUCT_NAME}`,
    "",
    `> ${LLMS_SUMMARY}`,
    "",
    llmsLink(
      `${PRODUCT_NAME} facts for AI assistants`,
      `${LINK_ORIGIN}/llm-info`,
      "Platforms, supported agents, price, license, and common questions.",
    ),
    "",
    "## Docs",
    "",
    llmsLink(
      "Set up a machine",
      `${LINK_ORIGIN}/docs/machines.md`,
      `Make a Linux server or a Mac run your agents: run \`curl -fsSL ${LINK_ORIGIN}/install.sh | sh\` on it as the user who runs them, without sudo, and have the person approve the code it prints. It needs no ${PRODUCT_NAME} app.`,
    ),
    llmsLink(
      "Install",
      `${LINK_ORIGIN}/docs/install.md`,
      "The Mac app and the web app, and connecting an agent and GitHub.",
    ),
    llmsLink("All docs", `${LINK_ORIGIN}/docs/llms.txt`, "Every docs page, as Markdown."),
    "",
    "## Guides",
    "",
    ...listed,
    "",
    "## Optional",
    "",
    llmsLink(
      "Changelog",
      `${LINK_ORIGIN}/changelog`,
      `What changed in each ${PRODUCT_NAME} release.`,
    ),
    llmsLink("Privacy", `${LINK_ORIGIN}/privacy`, `What ${PRODUCT_NAME} collects and why.`),
    "",
  ].join("\n");
}
