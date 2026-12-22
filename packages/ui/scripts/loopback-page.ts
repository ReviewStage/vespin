import { Buffer } from "node:buffer";
import { readFile, writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import {
  AUTH_PAGE_MARK,
  AUTH_PAGE_TONE,
  type AuthPageMark,
  type AuthPageTone,
} from "@repo/features/auth-page-document";
import { compile, optimize } from "@tailwindcss/node";
import { Array as Arr } from "effect";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthMark } from "../src/components/auth-page/auth-mark.js";
import { AuthPage } from "../src/components/auth-page/auth-page.js";
import { MARK_PROVIDER, type MarkProvider } from "../src/marks/provider-mark.js";

const OUT = fileURLToPath(
  new URL("../../features/src/generated/auth-page-art.ts", import.meta.url),
);

const FAVICON = fileURLToPath(new URL("../../brand/assets/icon/favicon.svg", import.meta.url));

const GEIST_LATIN = fileURLToPath(
  import.meta.resolve("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"),
);

const UI_SRC = fileURLToPath(new URL("../src/", import.meta.url));

const SLOT = {
  TITLE: "@@loopback-title@@",
  DESCRIPTION: "@@loopback-description@@",
  ACTION: "@@auth-page-action@@",
  ACTION_LABEL: "@@auth-page-action-label@@",
  ACTION_HREF: "@@auth-page-action-href@@",
} as const;

const ACTION_OPENING = '<div class="ui-auth-action ';

const MARK_PROVIDER_OF = {
  [AUTH_PAGE_MARK.VESPIN]: undefined,
  [AUTH_PAGE_MARK.GOOGLE]: MARK_PROVIDER.GOOGLE,
  [AUTH_PAGE_MARK.GITHUB]: MARK_PROVIDER.GITHUB,
} as const satisfies Record<AuthPageMark, MarkProvider | undefined>;

const BADGE_TONE_OF = {
  [AUTH_PAGE_TONE.COMPLETE]: AUTH_PAGE_TONE.COMPLETE,
  [AUTH_PAGE_TONE.DANGER]: AUTH_PAGE_TONE.DANGER,
  [AUTH_PAGE_TONE.NONE]: undefined,
} as const;

const ENTRY_CSS = `
@import "tailwindcss";
@import "./tokens/geist-scale.css";
@import "./tokens/scale.css";
@import "./tokens/profiles.css";
@import "./tokens/geist.css";
@import "./tokens/palettes.css";
@import "./tokens/brand.css";
@import "./tokens/status-tone.css";
@import "./tokens/motion-tokens.css";
@import "./components/button/button.css";
@import "./components/card/card.css";
@import "./components/auth-page/auth-page.css";
@import "./marks/product-mark.css";
@import "./marks/provider-mark.css";
@import "./tailwind/theme.css";

@layer base {
  html { font-family: var(--ui-font-sans); }
  body {
    background: var(--ui-color-ground);
    color: var(--ui-color-text);
    line-height: var(--ui-type-reading-leading);
    -webkit-font-smoothing: antialiased;
  }
}
`;

function rendered(mark: AuthPageMark, tone: AuthPageTone, withAction: boolean): string {
  return renderToStaticMarkup(
    createElement(AuthPage, {
      mark: createElement(AuthMark, {
        provider: MARK_PROVIDER_OF[mark],
        tone: BADGE_TONE_OF[tone],
      }),
      title: SLOT.TITLE,
      description: SLOT.DESCRIPTION,
      action: withAction ? { label: SLOT.ACTION_LABEL, href: SLOT.ACTION_HREF } : undefined,
    }),
  );
}

function splitAction(mark: AuthPageMark, tone: AuthPageTone) {
  const without = rendered(mark, tone, false);
  const withAction = rendered(mark, tone, true);
  const start = withAction.indexOf(ACTION_OPENING);
  const after = without.slice(start);

  if (start < 0 || !without.startsWith(withAction.slice(0, start)) || !withAction.endsWith(after))
    throw new Error("AuthPage's action is no longer a block set in between its other parts");

  return {
    page: without.slice(0, start) + SLOT.ACTION + after,
    action: withAction.slice(start, withAction.length - after.length),
  };
}

function pages() {
  const actions = new Set<string>();

  const pageOf = (mark: AuthPageMark, tone: AuthPageTone) => {
    const { page, action } = splitAction(mark, tone);

    actions.add(action);

    return page;
  };

  const byTone = (mark: AuthPageMark) => ({
    [AUTH_PAGE_TONE.COMPLETE]: pageOf(mark, AUTH_PAGE_TONE.COMPLETE),
    [AUTH_PAGE_TONE.DANGER]: pageOf(mark, AUTH_PAGE_TONE.DANGER),
    [AUTH_PAGE_TONE.NONE]: pageOf(mark, AUTH_PAGE_TONE.NONE),
  });

  const markup = {
    [AUTH_PAGE_MARK.VESPIN]: byTone(AUTH_PAGE_MARK.VESPIN),
    [AUTH_PAGE_MARK.GOOGLE]: byTone(AUTH_PAGE_MARK.GOOGLE),
    [AUTH_PAGE_MARK.GITHUB]: byTone(AUTH_PAGE_MARK.GITHUB),
  };

  const [action, ...others] = actions;

  if (action === undefined || others.length > 0)
    throw new Error("AuthPage's action no longer draws the same on every page");

  return { markup, action };
}

function candidates(documents: readonly string[]): string[] {
  const classes = documents.flatMap((html) =>
    [...html.matchAll(/class="([^"]*)"/gu)].flatMap((match) => (match[1] ?? "").split(/\s+/u)),
  );

  return [...new Set(classes)].filter((name) => name !== "");
}

async function stylesheet(classes: readonly string[]): Promise<string> {
  const compiler = await compile(ENTRY_CSS, { base: UI_SRC, onDependency: () => {} });
  const font = (await readFile(GEIST_LATIN)).toString("base64");

  const face =
    `@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;` +
    `src:url(data:font/woff2;base64,${font}) format("woff2-variations")}`;

  return optimize(face + compiler.build([...classes]), { minify: true }).code.trim();
}

const LINE_WIDTH = 100;

const SHORT_KEY = 5;

function quoted(words: string): string {
  const json = JSON.stringify(words);
  const doubles = words.split('"').length;
  const singles = words.split("'").length;

  if (doubles <= singles) return json;

  const inner = json
    .slice(1, -1)
    .replace(/\\(.)/gu, (sequence, character: string) => (character === '"' ? '"' : sequence))
    .replaceAll("'", "\\'");

  return `'${inner}'`;
}

type Member = readonly [key: string, value: string | readonly Member[]];

function isNested(value: Member[1]): value is readonly Member[] {
  return Arr.isArray(value);
}

function membersOf(record: Readonly<Record<string, string>>): readonly Member[] {
  return Object.entries(record);
}

function literal(members: readonly Member[], depth = 0): string {
  const indent = "  ".repeat(depth + 1);

  const lines = members.map(([key, value]) => {
    if (isNested(value)) return `${indent}${key}: ${literal(value, depth + 1)},`;

    const line = `${indent}${key}: ${quoted(value)},`;

    return line.length <= LINE_WIDTH || key.length < SHORT_KEY
      ? line
      : `${indent}${key}:\n${indent}  ${quoted(value)},`;
  });

  return `{\n${lines.join("\n")}\n${"  ".repeat(depth)}}`;
}

async function source(): Promise<string> {
  const { markup: markupByMark, action } = pages();

  const documents = [
    action,
    ...Object.values(markupByMark).flatMap((byTone) => Object.values(byTone)),
  ];

  const style = await stylesheet(candidates(documents));
  const favicon = (await readFile(FAVICON, "utf8")).trim();

  const art: readonly Member[] = [
    ["SLOT", membersOf(SLOT)],
    ["STYLE", style],
    ["FAVICON", `data:image/svg+xml;base64,${Buffer.from(favicon).toString("base64")}`],
    ["ACTION", action],
    [
      "MARKUP",
      Object.entries(markupByMark).map(([mark, byTone]): Member => [mark, membersOf(byTone)]),
    ],
  ];

  return (
    "// Generated by packages/ui/scripts/loopback-page.ts. Do not edit by hand: change\n" +
    "// `@repo/ui`'s AuthPage, AuthMark, or theme and re-run it.\n" +
    "//\n" +
    "// The one-document auth page's art: AuthPage's markup with its words as\n" +
    "// slots, by mark then tone, the sheet it draws with, the site's favicon,\n" +
    "// and the action a page may set in.\n\n" +
    `export const AUTH_PAGE_ART = ${literal(art)} as const;\n`
  );
}

const wanted = await source();

if (argv.includes("--check")) {
  const kept = await readFile(OUT, "utf8").catch(() => "");

  if (kept !== wanted) {
    console.error(
      "error: the one-document auth page art no longer matches @repo/ui's AuthPage; run pnpm --dir packages/ui exec tsx scripts/loopback-page.ts",
    );
    exit(1);
  }
} else {
  await writeFile(OUT, wanted);
}
