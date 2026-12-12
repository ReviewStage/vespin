import { describe, expect, it } from "vitest";
import {
  PAGE_DEFAULT_LAYER,
  PAGE_DEFAULT_STYLES,
  PAGE_THEME_SCHEME,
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
});
