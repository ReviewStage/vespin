import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readPageById } from "@repo/database/models/task-pages";
import { decodeMention, MENTION_KIND, mentionLinksIn } from "@repo/features/mention-link";
import { Effect, Option } from "effect";
import { SANDBOX_DOOR_MAX_BYTES } from "../agents/workspace-mcp/sandbox-door.js";
import { logStoreFailure } from "../http/store-failure.js";
import { standalonePageDocument } from "../pages/standalone-page-document.js";
import type { SlackUpload } from "./slack-bot.js";

const PAGE_FILE_EXTENSION = ".html";

const PAGE_FILE_FALLBACK = "page";

const PAGE_SLUG_CHARS = 60;

const MAX_PAGE_FILES = 10;

const NOT_SLUG = /[^a-z0-9]+/gu;

const EDGE_DASHES = /^-+|-+$/gu;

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
