import { Schema as EffectSchema } from "effect";

const PAGE_THEME_ASK_TYPE = "app-page-theme-ask";

const PAGE_THEME_TYPE = "app-page-theme";

export const PAGE_THEME_WORN_EVENT = "app-page-theme-worn";

export const PAGE_WIDE_CLASS = "page-wide";

const PAGE_THEME_LEGACY_PREFIX = "--vespin-";

export const PAGE_THEME_SCHEME = {
  DARK: "dark",
  LIGHT: "light",
} as const;

type PageThemeScheme = (typeof PAGE_THEME_SCHEME)[keyof typeof PAGE_THEME_SCHEME];

export const PAGE_THEME_VARIABLE = {
  BACKGROUND: "--app-background",
  FOREGROUND: "--app-foreground",
  MUTED_FOREGROUND: "--app-muted-foreground",
  SURFACE: "--app-surface",
  WELL: "--app-well",
  BORDER: "--app-border",
  BORDER_STRONG: "--app-border-strong",
  ACCENT: "--app-accent",
  ACCENT_FOREGROUND: "--app-accent-foreground",
  ACCENT_TEXT: "--app-accent-text",
  SUCCESS: "--app-success",
  WARNING: "--app-warning",
  DANGER: "--app-danger",
  CHART_1: "--app-chart-1",
  CHART_2: "--app-chart-2",
  CHART_3: "--app-chart-3",
  CHART_4: "--app-chart-4",
  CHART_5: "--app-chart-5",
  FONT_SANS: "--app-font-sans",
  FONT_MONO: "--app-font-mono",
  TEXT_SIZE: "--app-text-size",
  TEXT_LEADING: "--app-text-leading",
  RADIUS: "--app-radius",
  READING_WIDTH: "--app-reading-width",
  SCROLLBAR: "--app-scrollbar",
} as const;

export type PageThemeVariable = (typeof PAGE_THEME_VARIABLE)[keyof typeof PAGE_THEME_VARIABLE];

export interface PageTheme {
  readonly scheme: PageThemeScheme;
  readonly variables: Readonly<Record<PageThemeVariable, string>>;
  readonly inset: string;
  readonly narrowInset: string;
}

export const pageThemeAskSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(PAGE_THEME_ASK_TYPE),
});

type PageThemeMessageResult = {
  readonly type: typeof PAGE_THEME_TYPE;
  readonly scheme: PageThemeScheme;
  readonly variables: Readonly<Record<string, string>>;
  readonly inset: string;
  readonly narrowInset: string;
};

export function pageThemeMessage(theme: PageTheme): PageThemeMessageResult {
  return {
    type: PAGE_THEME_TYPE,
    scheme: theme.scheme,
    variables: theme.variables,
    inset: theme.inset,
    narrowInset: theme.narrowInset,
  };
}

export const PAGE_DEFAULT_LAYER = "vespin-page-defaults";

export const PAGE_DEFAULT_STYLES =
  `@layer ${PAGE_DEFAULT_LAYER}{` +
  `:where(*),:where(*)::before,:where(*)::after{box-sizing:border-box}` +
  `:where(html){-webkit-text-size-adjust:100%}` +
  `:where(*){scrollbar-color:transparent transparent;scrollbar-width:thin}` +
  `:where(*:hover,*:focus-within){scrollbar-color:var(${PAGE_THEME_VARIABLE.SCROLLBAR}) transparent}` +
  `:where(body){margin:0;background:transparent;color:var(${PAGE_THEME_VARIABLE.FOREGROUND});font-family:var(${PAGE_THEME_VARIABLE.FONT_SANS});font-size:var(${PAGE_THEME_VARIABLE.TEXT_SIZE});line-height:var(${PAGE_THEME_VARIABLE.TEXT_LEADING});overflow-wrap:break-word;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}` +
  `:where(body>:first-child){margin-top:0}` +
  `:where(body>:last-child){margin-bottom:0}` +
  `:where(h1,h2,h3,h4){color:var(${PAGE_THEME_VARIABLE.FOREGROUND});font-weight:600;text-wrap:balance}` +
  `:where(h1){margin:0 0 .45em;font-size:1.75em;line-height:1.2;letter-spacing:-.025em}` +
  `:where(h2){margin:2.25em 0 .7em;padding-top:1.1em;border-top:1px solid var(${PAGE_THEME_VARIABLE.BORDER});font-size:1.2em;line-height:1.3;letter-spacing:-.015em}` +
  `:where(h2:first-child){margin-top:0;padding-top:0;border-top:0}` +
  `:where(h3){margin:1.5em 0 .45em;font-size:1em;line-height:1.4;letter-spacing:-.01em}` +
  `:where(h4){margin:1.35em 0 .4em;color:var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});font-size:.82em;line-height:1.4;letter-spacing:.04em;text-transform:uppercase}` +
  `:where(p){margin:0 0 .85em;text-wrap:pretty;overflow-wrap:anywhere}` +
  `:where(ul,ol){margin:0 0 .9em;padding-left:1.4em}` +
  `:where(li){margin:.3em 0;overflow-wrap:anywhere}` +
  `:where(li)::marker{color:var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});font-variant-numeric:tabular-nums}` +
  `:where(li>ul,li>ol){margin:.25em 0 0}` +
  `:where(strong,b){color:var(${PAGE_THEME_VARIABLE.FOREGROUND});font-weight:600}` +
  `:where(small){color:var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});font-size:.86em}` +
  `:where(hr){margin:1.75em 0;border:0;border-top:1px solid var(${PAGE_THEME_VARIABLE.BORDER})}` +
  `:where(img,svg){max-width:100%;height:auto}` +
  `:where(a){color:var(${PAGE_THEME_VARIABLE.ACCENT_TEXT});text-decoration:underline;text-decoration-color:color-mix(in srgb,var(${PAGE_THEME_VARIABLE.ACCENT_TEXT}) 35%,transparent);text-underline-offset:2px;text-decoration-thickness:1px}` +
  `:where(a:hover){text-decoration-color:currentColor}` +
  `:where(mark){padding:.05em .3em;border-radius:4px;background:color-mix(in srgb,var(${PAGE_THEME_VARIABLE.ACCENT}) 16%,transparent);color:var(${PAGE_THEME_VARIABLE.FOREGROUND})}` +
  `:where(blockquote){margin:1.1em 0;padding:.7em 1em;border-left:2.5px solid var(${PAGE_THEME_VARIABLE.ACCENT});border-radius:0 calc(var(${PAGE_THEME_VARIABLE.RADIUS}) * .6) calc(var(${PAGE_THEME_VARIABLE.RADIUS}) * .6) 0;background:color-mix(in srgb,var(${PAGE_THEME_VARIABLE.ACCENT}) 5%,var(${PAGE_THEME_VARIABLE.WELL}));color:var(${PAGE_THEME_VARIABLE.FOREGROUND})}` +
  `:where(blockquote>:first-child){margin-top:0}` +
  `:where(blockquote>:last-child){margin-bottom:0}` +
  `:where(code){padding:.12em .38em;border:1px solid var(${PAGE_THEME_VARIABLE.BORDER});border-radius:5px;background:var(${PAGE_THEME_VARIABLE.WELL});color:var(${PAGE_THEME_VARIABLE.FOREGROUND});font-family:var(${PAGE_THEME_VARIABLE.FONT_MONO});font-size:.87em}` +
  `:where(pre){margin:1em 0;padding:.85em 1em;border:1px solid var(${PAGE_THEME_VARIABLE.BORDER});border-radius:calc(var(${PAGE_THEME_VARIABLE.RADIUS}) * .7);background:var(${PAGE_THEME_VARIABLE.WELL});overflow-x:auto;overscroll-behavior-x:contain;font-family:var(${PAGE_THEME_VARIABLE.FONT_MONO});font-size:.86em;line-height:1.55}` +
  `:where(pre>code){padding:0;border:0;border-radius:0;background:transparent;font-size:inherit}` +
  `:where(kbd){padding:.1em .4em;border:1px solid var(${PAGE_THEME_VARIABLE.BORDER});border-bottom-width:2px;border-radius:5px;background:var(${PAGE_THEME_VARIABLE.SURFACE});font-family:var(${PAGE_THEME_VARIABLE.FONT_MONO});font-size:.8em}` +
  `:where(table){width:100%;max-width:100%;margin:1em 0;border:1px solid var(${PAGE_THEME_VARIABLE.BORDER});border-radius:calc(var(${PAGE_THEME_VARIABLE.RADIUS}) * .7);border-collapse:separate;border-spacing:0;overflow:hidden;font-size:.92em;font-variant-numeric:tabular-nums;text-align:left}` +
  `:where(th,td){padding:.55em .8em;border-bottom:1px solid var(${PAGE_THEME_VARIABLE.BORDER});vertical-align:top}` +
  `:where(th){background:var(${PAGE_THEME_VARIABLE.WELL});color:var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});font-size:.86em;font-weight:600;letter-spacing:-.005em}` +
  `:where(tr:last-child>td){border-bottom:0}` +
  `:where(tbody tr:hover){background:color-mix(in srgb,var(${PAGE_THEME_VARIABLE.FOREGROUND}) 2.5%,transparent)}` +
  `@media (max-width:560px){:where(table){display:block;overflow-x:auto;overscroll-behavior-x:contain}}` +
  `:where(details){margin:.85em 0;border:1px solid var(${PAGE_THEME_VARIABLE.BORDER});border-radius:calc(var(${PAGE_THEME_VARIABLE.RADIUS}) * .7);background:var(${PAGE_THEME_VARIABLE.SURFACE});overflow:hidden}` +
  `:where(details+details){margin-top:.5em}` +
  `:where(summary){display:flex;align-items:center;gap:.65em;min-height:2.6em;padding:.65em .9em;color:var(${PAGE_THEME_VARIABLE.FOREGROUND});font-weight:500;cursor:pointer;list-style:none;user-select:none}` +
  `:where(summary)::-webkit-details-marker{display:none}` +
  `:where(summary)::before{content:"";flex:none;width:.42em;height:.42em;border-right:1.5px solid var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});border-bottom:1.5px solid var(${PAGE_THEME_VARIABLE.MUTED_FOREGROUND});transform:rotate(-45deg);transition:transform 120ms ease}` +
  `:where(summary:hover){background:color-mix(in srgb,var(${PAGE_THEME_VARIABLE.FOREGROUND}) 3%,transparent)}` +
  `:where(details[open]>summary){border-bottom:1px solid var(${PAGE_THEME_VARIABLE.BORDER});background:var(${PAGE_THEME_VARIABLE.WELL})}` +
  `:where(details[open]>summary)::before{border-color:var(${PAGE_THEME_VARIABLE.ACCENT_TEXT});transform:rotate(45deg) translateY(-1px)}` +
  `:where(details>:not(summary)){margin-inline:.9em}` +
  `:where(details>summary+*){margin-top:.8em}` +
  `:where(details>:last-child:not(summary)){margin-bottom:.85em}` +
  `:where(details>table){width:calc(100% - 1.8em)}` +
  `}`;

export const PAGE_THEME_SCRIPT = `(() => {
  "use strict";
  const TYPE = ${JSON.stringify(PAGE_THEME_TYPE)};
  const ASK = ${JSON.stringify(PAGE_THEME_ASK_TYPE)};
  const PREFIX = "--app-";
  const LEGACY = ${JSON.stringify(PAGE_THEME_LEGACY_PREFIX)};
  const NAME = /^--app-[a-z0-9-]+$/;
  const VALUE = /^[^;{}<>\\\\]*$/;
  const WIDE = ${JSON.stringify(PAGE_WIDE_CLASS)};
  const WORN = ${JSON.stringify(PAGE_THEME_WORN_EVENT)};
  const DEFAULTS = ${JSON.stringify(PAGE_DEFAULT_STYLES)};
  const FIT_GRID = "data-vespin-fit-grid";
  const SCROLL_X = "data-vespin-scroll-x";
  const READING =
    "html{container-type:inline-size}" +
    "body{max-width:var(${PAGE_THEME_VARIABLE.READING_WIDTH})}html>body{margin-inline:auto}" +
    ":where(body)." + WIDE + "{max-width:none}" +
    ":where(body) ." + WIDE + "{box-sizing:border-box;width:100cqw;max-width:none;margin-inline:calc((100% - 100cqw) / 2)}" +
    ":where(body ." + WIDE + "){justify-content:safe center}" +
    "[" + FIT_GRID + "]>*{grid-column:auto!important;min-width:0}" +
    "[" + SCROLL_X + "]{overflow-x:auto!important;overscroll-behavior-x:contain!important;max-width:100%!important;min-width:0!important}" +
    "[" + SCROLL_X + "=inline]{display:inline-block!important;vertical-align:top}" +
    "table[" + SCROLL_X + "]{display:block!important}";
  const SKIP = { SCRIPT: 1, STYLE: 1, META: 1, LINK: 1, NOSCRIPT: 1 };
  const CLIPPED = { auto: 1, scroll: 1, hidden: 1, clip: 1 };
  const GROUP = { grid: 1, "inline-grid": 1, flex: 1, "inline-flex": 1 };
  const SLACK = 1;
  let sheet = null;
  let lastWidth = -1;
  let lastScrollWidth = -1;

  const markScroll = (el, style) => {
    el.setAttribute(SCROLL_X, style.display === "inline" ? "inline" : "");
  };

  const fitGrids = (parent) => {
    for (const child of parent.children) {
      if (!(child instanceof HTMLElement) || SKIP[child.tagName]) continue;
      const style = getComputedStyle(child);
      if (CLIPPED[style.overflowX]) continue;
      if ((style.display === "grid" || style.display === "inline-grid") && child.scrollWidth > child.clientWidth + SLACK) {
        child.setAttribute(FIT_GRID, "");
      }
      fitGrids(child);
    }
  };

  const containBox = (parent, left, right, rootWidth) => {
    for (const child of parent.children) {
      if (!(child instanceof HTMLElement) || SKIP[child.tagName]) continue;
      const style = getComputedStyle(child);
      const rect = child.getBoundingClientRect();
      const wide = child.classList.contains(WIDE);
      const boundLeft = wide ? 0 : left;
      const boundRight = wide ? rootWidth : right;
      const selfOver = rect.right > boundRight + SLACK || rect.left < boundLeft - SLACK;
      if (selfOver) {
        markScroll(child, style);
        continue;
      }
      if (CLIPPED[style.overflowX]) continue;
      if (child.scrollWidth <= child.clientWidth + SLACK) continue;
      if (child.tagName === "TABLE" || child.tagName === "PRE" || GROUP[style.display] || child.children.length === 0) {
        markScroll(child, style);
        continue;
      }
      containBox(child, Math.max(boundLeft, rect.left), Math.min(boundRight, rect.right), rootWidth);
      if (child.scrollWidth > child.clientWidth + SLACK && child.querySelector("." + WIDE) === null) {
        markScroll(child, style);
      }
    }
  };

  const contain = (force) => {
    const root = document.documentElement;
    const body = document.body;
    if (root === null || body === null) return;
    const width = root.clientWidth;
    if (width <= 0) return;
    const widthChanged = width !== lastWidth;
    if (!force && !widthChanged && (root.scrollWidth <= width + SLACK || root.scrollWidth === lastScrollWidth)) return;
    lastWidth = width;
    if (force || widthChanged) {
      for (const el of body.querySelectorAll("[" + FIT_GRID + "]")) el.removeAttribute(FIT_GRID);
      for (const el of body.querySelectorAll("[" + SCROLL_X + "]")) el.removeAttribute(SCROLL_X);
    }
    if (root.scrollWidth > width + SLACK) {
      fitGrids(body);
      if (root.scrollWidth > width + SLACK) containBox(body, 0, width, width);
    }
    lastScrollWidth = root.scrollWidth;
  };

  const watchContain = () => {
    contain(true);
    if (typeof ResizeObserver !== "function") return;
    const sizes = new ResizeObserver(() => contain(false));
    sizes.observe(document.documentElement);
    if (document.body !== null) sizes.observe(document.body);
  };

  const length = (value) => typeof value === "string" && value !== "" && VALUE.test(value);
  const wear = (scheme, variables, inset, narrowInset) => {
    let rules = "color-scheme:" + (scheme === "dark" ? "dark" : "light") + ";";
    for (const name of Object.keys(variables)) {
      const value = variables[name];
      if (!NAME.test(name) || typeof value !== "string" || !VALUE.test(value)) continue;
      rules += name + ":" + value + ";" + LEGACY + name.slice(PREFIX.length) + ":" + value + ";";
    }
    if (sheet === null) {
      sheet = document.createElement("style");
      const head = document.head || document.documentElement;
      head.insertBefore(sheet, head.firstChild);
    }
    let room = length(inset) ? "html:root{box-sizing:border-box;padding:" + inset + "}" : "";
    if (room !== "" && length(narrowInset)) room += "@media (max-width:479.98px){html:root{padding:" + narrowInset + "}}";
    sheet.textContent = ":root{" + rules + "}" + room + READING + DEFAULTS;
    if (document.readyState !== "loading") contain(true);
    dispatchEvent(new Event(WORN));
  };

  if (document.readyState === "loading") addEventListener("DOMContentLoaded", watchContain, { once: true });
  else watchContain();
  addEventListener("load", () => contain(true), { once: true });

  addEventListener("message", (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (data === null || typeof data !== "object" || data.type !== TYPE) return;
    if (data.variables === null || typeof data.variables !== "object") return;
    wear(data.scheme, data.variables, data.inset, data.narrowInset);
  });
  parent.postMessage({ type: ASK }, "*");
})();`;
