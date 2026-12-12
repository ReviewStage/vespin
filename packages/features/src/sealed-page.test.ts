import { describe, expect, it } from "vitest";
import {
  PAGE_DEFAULT_LAYER,
  PAGE_DEFAULT_STYLES,
  PAGE_THEME_SCHEME,
  PAGE_THEME_SCRIPT,
  PAGE_THEME_VARIABLE,
  PAGE_WIDE_CLASS,
  type PageTheme,
} from "./page-theme.js";
import { sealedPageDocument } from "./sealed-page.js";

const THEME: PageTheme = {
  scheme: PAGE_THEME_SCHEME.LIGHT,
  // SAFETY: nothing under test reads a variable of the theme.
  variables: {} as PageTheme["variables"],
  inset: "16px",
  narrowInset: "16px",
};

describe("sealedPageDocument", () => {
  it("seals a page ahead of a script that a comment closed by --!> leaves standing before its doctype", () => {
    const sealed = sealedPageDocument(
      "<!-- a --!><script>leak()</script><!-- b --><!doctype html><p>Hi</p>",
      THEME,
    );

    expect(sealed.indexOf("Content-Security-Policy")).toBeLessThan(
      sealed.indexOf("<script>leak()"),
    );
  });

  it("embeds the low-specificity Vespin host defaults layer in the theme script", () => {
    const sealed = sealedPageDocument("<!doctype html><h1>Title</h1><p>Body</p>", THEME);

    expect(PAGE_DEFAULT_STYLES.startsWith(`@layer ${PAGE_DEFAULT_LAYER}{`)).toBe(true);
    expect(sealed).toContain(`@layer ${PAGE_DEFAULT_LAYER}`);

    for (const element of [
      "h1",
      "h2",
      "h3",
      "table",
      "details",
      "summary",
      "blockquote",
      "code",
      "pre",
      "hr",
      "mark",
    ]) {
      expect(PAGE_DEFAULT_STYLES).toContain(`:where(${element}`);
    }
  });

  it("applies the host inset on html:root with border-box so a page's html reset cannot zero it", () => {
    const sealed = sealedPageDocument(
      "<!doctype html><html><head><style>html,body{margin:0;padding:0}</style></head><body><p>Hi</p></body></html>",
      { ...THEME, inset: "20px", narrowInset: "16px" },
    );

    expect(sealed).toContain("html:root{box-sizing:border-box;padding:");
    expect(sealed).toContain("@media (max-width:479.98px){html:root{padding:");
    expect(PAGE_DEFAULT_STYLES).not.toContain("html:root");
  });

  it("layers reading-width and page-wide rules with zero specificity so an author's .page-wide rule overrides them cleanly", () => {
    const bodyWideSelector = `:where(body.${PAGE_WIDE_CLASS}){max-width:none}`;
    const descWideSelector = `:where(body .${PAGE_WIDE_CLASS}){box-sizing:border-box;width:100cqw;max-width:none;margin-inline:calc((100% - 100cqw) / 2);justify-content:safe center}`;

    expect(PAGE_DEFAULT_STYLES).toContain(
      `:where(body){margin:0;margin-inline:auto;max-width:var(${PAGE_THEME_VARIABLE.READING_WIDTH});`,
    );
    expect(PAGE_DEFAULT_STYLES).toContain(bodyWideSelector);
    expect(PAGE_DEFAULT_STYLES).toContain(descWideSelector);
    expect(PAGE_DEFAULT_STYLES.indexOf(bodyWideSelector)).toBeGreaterThan(
      PAGE_DEFAULT_STYLES.indexOf(":where(body){"),
    );
    expect(PAGE_DEFAULT_STYLES.indexOf(descWideSelector)).toBeGreaterThan(
      PAGE_DEFAULT_STYLES.indexOf(":where(table){"),
    );

    const scriptWithoutDefaults = PAGE_THEME_SCRIPT.replace(
      JSON.stringify(PAGE_DEFAULT_STYLES),
      "",
    );

    expect(scriptWithoutDefaults).not.toContain(`body .${PAGE_WIDE_CLASS}`);
    expect(scriptWithoutDefaults).not.toContain(`body.${PAGE_WIDE_CLASS}`);
    expect(scriptWithoutDefaults).not.toContain("body{max-width:");
    expect(scriptWithoutDefaults).not.toContain("html>body{margin-inline:auto}");
    expect(scriptWithoutDefaults).toContain("html{container-type:inline-size}");
  });
});
