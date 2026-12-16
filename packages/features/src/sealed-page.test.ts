import { describe, expect, it } from "vitest";
import {
  PAGE_DEFAULT_LAYER,
  PAGE_DEFAULT_STYLES,
  PAGE_THEME_SCHEME,
  PAGE_THEME_SCRIPT,
  PAGE_THEME_VARIABLE,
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

  it("gives page-wide breakout single-class specificity so author .page-wide rules override it while keeping body centering and table breakout intact", () => {
    expect(PAGE_THEME_SCRIPT).toContain("html>body{margin-inline:auto}");
    expect(PAGE_THEME_SCRIPT).toContain('":where(body)." + WIDE + "{max-width:none}"');
    expect(PAGE_THEME_SCRIPT).toContain(
      '":where(body) ." + WIDE + "{box-sizing:border-box;width:100cqw;max-width:none;margin-inline:calc((100% - 100cqw) / 2)}"',
    );
    expect(PAGE_THEME_SCRIPT).not.toContain('"body." + WIDE');
    expect(PAGE_THEME_SCRIPT).not.toContain('"body ." + WIDE');
  });

  it("draws the host's thin scrollbar only while the page or a scroller in it is hovered or focused", () => {
    expect(PAGE_THEME_VARIABLE.SCROLLBAR).toBe("--app-scrollbar");
    expect(PAGE_DEFAULT_STYLES).toContain(
      ":where(*){scrollbar-color:transparent transparent;scrollbar-width:thin}",
    );
    expect(PAGE_DEFAULT_STYLES).toContain(
      ":where(*:hover,*:focus-within){scrollbar-color:var(--app-scrollbar) transparent}",
    );
  });

  it("wraps long words in body containers and contains overflowing grids and wide boxes without clipping", () => {
    const sealed = sealedPageDocument(
      "<!doctype html><div class='cards'><div class='card' style='grid-column:span 2'>Wide</div></div>",
      THEME,
    );

    expect(PAGE_DEFAULT_STYLES).toContain("overflow-wrap:break-word");
    expect(PAGE_THEME_SCRIPT).toContain("data-vespin-fit-grid");
    expect(PAGE_THEME_SCRIPT).toContain("grid-column:auto!important;min-width:0");
    expect(PAGE_THEME_SCRIPT).toContain("data-vespin-scroll-x");
    expect(PAGE_THEME_SCRIPT).toContain(
      "overflow-x:auto!important;overscroll-behavior-x:contain!important;max-width:100%!important;min-width:0!important",
    );
    expect(PAGE_THEME_SCRIPT).toContain('table[" + SCROLL_X + "]{display:block!important}');
    expect(sealed).toContain("data-vespin-fit-grid");
  });
});
