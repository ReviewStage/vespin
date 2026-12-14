import { BRAND_PALETTE } from "@repo/brand";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readPageById } from "@repo/database/models/task-pages";
import { decodeMention, MENTION_KIND, mentionLinksIn } from "@repo/features/mention-link";
import { doctypeEnd } from "@repo/features/page-find";
import { PAGE_DOCUMENT_CONTENT_SECURITY_POLICY } from "@repo/features/page-policy";
import {
  PAGE_DEFAULT_STYLES,
  PAGE_THEME_VARIABLE,
  PAGE_WIDE_CLASS,
  type PageThemeVariable,
} from "@repo/features/page-theme";
import { escapeHtml } from "@repo/features/text-escape";
import { Effect, Option } from "effect";
import { SANDBOX_DOOR_MAX_BYTES } from "../agents/workspace-mcp/sandbox-door.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { SlackUpload } from "./slack-bot.js";

const PAGE_FILE_EXTENSION = ".html";

const PAGE_FILE_FALLBACK = "page";

const PAGE_SLUG_CHARS = 60;

const MAX_PAGE_FILES = 10;

const NOT_SLUG = /[^a-z0-9]+/gu;

const EDGE_DASHES = /^-+|-+$/gu;

const CHART_INKS = ["#008d7d", "#9f00f4", "#279141", "#e4106e", "#8f8f8f"] as const;

type PaletteColors = (typeof BRAND_PALETTE)[keyof typeof BRAND_PALETTE];

const SHARED_VARIABLES = {
  [PAGE_THEME_VARIABLE.CHART_1]: CHART_INKS[0],
  [PAGE_THEME_VARIABLE.CHART_2]: CHART_INKS[1],
  [PAGE_THEME_VARIABLE.CHART_3]: CHART_INKS[2],
  [PAGE_THEME_VARIABLE.CHART_4]: CHART_INKS[3],
  [PAGE_THEME_VARIABLE.CHART_5]: CHART_INKS[4],
  [PAGE_THEME_VARIABLE.FONT_SANS]:
    'Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif',
  [PAGE_THEME_VARIABLE.FONT_MONO]: '"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace',
  [PAGE_THEME_VARIABLE.TEXT_SIZE]: "15px",
  [PAGE_THEME_VARIABLE.TEXT_LEADING]: "1.6",
  [PAGE_THEME_VARIABLE.RADIUS]: "10px",
  [PAGE_THEME_VARIABLE.READING_WIDTH]: "760px",
} as const;

function colorVariables(colors: PaletteColors) {
  return {
    [PAGE_THEME_VARIABLE.BACKGROUND]: colors.GROUND,
    [PAGE_THEME_VARIABLE.FOREGROUND]: colors.TEXT,
    [PAGE_THEME_VARIABLE.MUTED_FOREGROUND]: colors.TEXT_MUTED,
    [PAGE_THEME_VARIABLE.SURFACE]: colors.SURFACE,
    [PAGE_THEME_VARIABLE.WELL]: colors.WELL,
    [PAGE_THEME_VARIABLE.BORDER]: colors.CHIP_EDGE,
    [PAGE_THEME_VARIABLE.BORDER_STRONG]: colors.CHIP_EDGE_STRONG,
    [PAGE_THEME_VARIABLE.ACCENT]: colors.ACCENT,
    [PAGE_THEME_VARIABLE.ACCENT_FOREGROUND]: colors.ON_ACCENT,
    [PAGE_THEME_VARIABLE.ACCENT_TEXT]: colors.ACCENT_TEXT,
    [PAGE_THEME_VARIABLE.SUCCESS]: colors.COMPLETE,
    [PAGE_THEME_VARIABLE.WARNING]: colors.ATTENTION,
    [PAGE_THEME_VARIABLE.DANGER]: colors.DANGER,
    [PAGE_THEME_VARIABLE.SCROLLBAR]: colors.FILL_STRONG,
  } as const;
}

const LEGACY_PREFIX = "--vespin-";

function declared(variables: Readonly<Partial<Record<PageThemeVariable, string>>>): string {
  return Object.entries(variables)
    .map(([name, value]) => {
      const legacy = `${LEGACY_PREFIX}${name.slice("--app-".length)}`;

      return `${name}:${value};${legacy}:${value};`;
    })
    .join("");
}

const STANDALONE_STYLES =
  `:root{color-scheme:light dark;${declared(SHARED_VARIABLES)}${declared(colorVariables(BRAND_PALETTE.LIGHT))}}` +
  `@media (prefers-color-scheme:dark){:root{${declared(colorVariables(BRAND_PALETTE.DARK))}}}` +
  `html{background:var(${PAGE_THEME_VARIABLE.BACKGROUND});padding:40px 24px}` +
  `@media (max-width:479.98px){html{padding:20px 16px}}` +
  `body{max-width:var(${PAGE_THEME_VARIABLE.READING_WIDTH});margin-inline:auto}` +
  `body.${PAGE_WIDE_CLASS},body .${PAGE_WIDE_CLASS}{max-width:none}` +
  PAGE_DEFAULT_STYLES;

export function standalonePageDocument(title: string, html: string): string {
  const head =
    `<!doctype html><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${PAGE_DOCUMENT_CONTENT_SECURITY_POLICY}">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapeHtml(title)}</title>` +
    `<style>${STANDALONE_STYLES}</style>`;

  return `${head}${html.slice(doctypeEnd(html))}`;
}

function pageFileName(title: string, taken: ReadonlySet<string>): string {
  const base =
    title.toLowerCase().replace(NOT_SLUG, "-").slice(0, PAGE_SLUG_CHARS).replace(EDGE_DASHES, "") ||
    PAGE_FILE_FALLBACK;

  let name = `${base}${PAGE_FILE_EXTENSION}`;

  for (let count = 2; taken.has(name); count += 1) {
    name = `${base}-${String(count)}${PAGE_FILE_EXTENSION}`;
  }

  return name;
}

function pageIdsIn(text: string): readonly string[] {
  const ids = mentionLinksIn(text).flatMap((link) => {
    const mention = decodeMention(link.target, null);

    return mention?.kind === MENTION_KIND.PAGE ? [mention.pageId] : [];
  });

  return [...new Set(ids)];
}

const encoder = new TextEncoder();

function pageUploadOf(
  userId: string,
  workspaceId: string,
  pageId: string,
): Effect.Effect<
  Option.Option<{ readonly title: string; readonly bytes: Uint8Array }>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(readPageById(userId, pageId, undefined), (found) =>
    Option.flatMap(found, ({ workspaceId: home, page }) => {
      if (home !== workspaceId) return Option.none();
      const bytes = encoder.encode(standalonePageDocument(page.title, page.html));

      return Option.some({ title: page.title, bytes });
    }),
  );
}

export function slackPageFilesOf(
  userId: string,
  workspaceId: string,
  text: string,
): Effect.Effect<readonly SlackUpload[], never, DatabaseServices> {
  return Effect.gen(function* () {
    const taken = new Set<string>();
    const uploads: SlackUpload[] = [];
    let room = SANDBOX_DOOR_MAX_BYTES;

    for (const pageId of pageIdsIn(text).slice(0, MAX_PAGE_FILES)) {
      const page = yield* pageUploadOf(userId, workspaceId, pageId).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => Option.none()),
      );

      if (Option.isNone(page) || page.value.bytes.byteLength > room) continue;
      room -= page.value.bytes.byteLength;
      const name = pageFileName(page.value.title, taken);
      taken.add(name);
      uploads.push({ name, title: page.value.title, bytes: page.value.bytes });
    }

    return uploads;
  });
}
