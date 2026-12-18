import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PANEL_PATH } from "@repo/features/link-home";
import { escapeHtml } from "@repo/features/text-escape";
import { Predicate, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { RELEASES } from "../src/ChangelogPage";
import { renderPrerenderedPages } from "../src/entry-server";
import { absoluteHref, type FaqEntry, faqAnswerHtml, faqLinks } from "../src/faq";
import { GUIDES } from "../src/GuidesPage";
import { HOME_FAQ } from "../src/home-faq";
import { SITE_PAGE } from "../src/SiteChrome";

const DOCS_NAVIGATION = fileURLToPath(new URL("../../docs/docs.json", import.meta.url));

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ["&amp;", "&"],
  ["&lt;", "<"],
  ["&gt;", ">"],
  ["&quot;", '"'],
  ["&#x27;", "'"],
]);

function textOf(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES.get(entity) ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

function homeMarkup(): string {
  const home = renderPrerenderedPages().find((page) => page.file === "index.html");

  if (home === undefined) throw new Error("index.html is not prerendered");

  return home.markup;
}

function itemOf(markup: string, entry: FaqEntry): string {
  const item = new RegExp(
    `<details(?:(?!</details>)[\\s\\S])*?id="${entry.id}"[\\s\\S]*?</details>`,
  ).exec(markup);

  if (item === null) throw new Error(`no <details> holds #${entry.id} in the home page`);

  return item[0];
}

const DocsPagesSchema = Schema.Array(
  Schema.Union([Schema.String, Schema.Struct({ pages: Schema.Array(Schema.String) })]),
);

const DocsNavigationSchema = Schema.fromJsonString(
  Schema.Struct({
    navigation: Schema.Struct({ groups: Schema.Array(Schema.Struct({ pages: DocsPagesSchema })) }),
  }),
);

function docsPages(): ReadonlySet<string> {
  const { navigation } = Schema.decodeUnknownSync(DocsNavigationSchema)(
    readFileSync(DOCS_NAVIGATION, "utf8"),
  );

  return new Set(
    navigation.groups.flatMap((group) =>
      group.pages.flatMap((page) => (Predicate.isString(page) ? [page] : page.pages)),
    ),
  );
}

describe("the home page FAQ", () => {
  it("prerenders every question and its whole answer while folded", () => {
    const markup = homeMarkup();

    for (const entry of HOME_FAQ) {
      const item = itemOf(markup, entry);
      const question = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(item)?.[1];

      expect(item.startsWith("<details") && !/^<details[^>]*\sopen/.test(item)).toBe(true);
      expect(textOf(question ?? "")).toBe(entry.question);
      expect(textOf(item)).toContain(textOf(faqAnswerHtml(entry)));

      for (const href of faqLinks([entry])) {
        expect(item).toContain(`href="${escapeHtml(href)}"`);
      }
    }
  });

  it("emits FAQPage structured data that says what the page says", () => {
    const home = renderPrerenderedPages().find((page) => page.file === "index.html");
    const [json] = home?.structuredData ?? [];
    const data = JSON.parse(json ?? "null");

    expect(json).not.toContain("</");
    expect(data["@type"]).toBe("FAQPage");
    expect(
      data.mainEntity.map((question: { name: string; acceptedAnswer: { text: string } }) => ({
        name: question.name,
        text: question.acceptedAnswer.text,
      })),
    ).toEqual(HOME_FAQ.map((entry) => ({ name: entry.question, text: faqAnswerHtml(entry) })));
  });

  it("links only to pages that exist", () => {
    const docs = docsPages();
    const guides = new Set(GUIDES.map((guide) => `/guides/${guide.slug}`));
    const releases = new Set(RELEASES.map((release) => `/changelog/${release.version}`));
    const site = new Set<string>([...Object.values(SITE_PAGE), PANEL_PATH, "/docs"]);

    for (const href of faqLinks(HOME_FAQ)) {
      const path = href.split("#")[0] ?? href;

      const known =
        site.has(path) ||
        guides.has(path) ||
        releases.has(path) ||
        (path.startsWith("/docs/") && docs.has(path.slice("/docs/".length))) ||
        absoluteHref(href).startsWith("https://github.com/ReviewStage/vespin");

      expect({ href, known }).toEqual({ href, known: true });
    }
  });
});
