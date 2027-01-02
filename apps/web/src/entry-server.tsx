import { LINK_ORIGIN } from "@repo/features/link-home";
import { renderToString } from "react-dom/server";
import { AboutPage } from "./AboutPage";
import { App } from "./App";
import { ChangelogPage, RELEASES } from "./ChangelogPage";
import {
  CHANGELOG_FEED_PATH,
  changelogFeed,
  changelogRoutes,
  type PageHead,
} from "./changelog-releases";
import { DownloadThanksPage } from "./DownloadThanksPage";
import { GUIDES, GuidesPage } from "./GuidesPage";
import { type GuideText, guideMarkdown, guideRoutes, LLMS_TEXT_FILE, llmsText } from "./guides";
import { LlmInfoPage } from "./LlmInfoPage";
import { NotFoundPage } from "./NotFoundPage";
import { PrivacyPage } from "./PrivacyPage";
import { SITE_PAGE } from "./SiteChrome";

const PRERENDERED_PAGES = {
  "index.html": App,
  "about.html": AboutPage,
  "llm-info.html": LlmInfoPage,
  "privacy.html": PrivacyPage,
  "download/thanks.html": DownloadThanksPage,
  "404.html": NotFoundPage,
} as const satisfies Readonly<Record<string, () => React.JSX.Element>>;

export interface PrerenderedPage {
  readonly file: string;
  readonly template: string | undefined;
  readonly markup: string;
  readonly head: PageHead | undefined;
}

export function renderPrerenderedPages(): readonly PrerenderedPage[] {
  const pages = Object.entries(PRERENDERED_PAGES).map(
    ([file, Page]): PrerenderedPage => ({
      file,
      template: undefined,
      markup: renderToString(<Page />),
      head: undefined,
    }),
  );

  const changelog = changelogRoutes(RELEASES).map(
    (route): PrerenderedPage => ({
      file: route.file,
      template: "changelog.html",
      markup: renderToString(<ChangelogPage view={route.view} />),
      head: route.head,
    }),
  );

  const guides = guideRoutes(GUIDES).map(
    (route): PrerenderedPage => ({
      file: route.file,
      template: "guides.html",
      markup: renderToString(<GuidesPage view={route.view} />),
      head: route.head,
    }),
  );

  return [...pages, ...changelog, ...guides];
}

export function renderTextFiles(): readonly GuideText[] {
  return [...GUIDES.map(guideMarkdown), { file: LLMS_TEXT_FILE, text: llmsText(GUIDES) }];
}

export function renderChangelogFeed() {
  return { file: CHANGELOG_FEED_PATH.slice(1), xml: changelogFeed(RELEASES) };
}

const SITEMAP_FILE = "sitemap.xml";

export function renderSitemap() {
  const updated = new Map<string, string | undefined>([
    ...Object.values(SITE_PAGE).map((path) => [path, undefined] as const),
    ...changelogRoutes(RELEASES).map((route) => [route.path, undefined] as const),
    ...guideRoutes(GUIDES).map((route) => [route.path, route.updated] as const),
  ]);

  const urls = [...updated].map(([path, day]) =>
    day === undefined
      ? `  <url><loc>${LINK_ORIGIN}${path}</loc></url>`
      : `  <url><loc>${LINK_ORIGIN}${path}</loc><lastmod>${day}</lastmod></url>`,
  );

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");

  return { file: SITEMAP_FILE, xml };
}
