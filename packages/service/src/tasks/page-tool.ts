import { posix } from "node:path";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { writePage } from "@repo/database/models/task-pages";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { LINK_DESTINATION, linkOf, mentionMarkdownLink } from "@repo/features/link-grammar";
import { PAGE_THEME_VARIABLE, PAGE_WIDE_CLASS } from "@repo/features/page-theme";
import {
  PAGE_BOUNDS,
  PAGE_OWNER,
  type PageOwner,
  type PageShower,
  type PageWrite,
  pageTitleSchema,
} from "@repo/features/page-wire";
import { isSecretFile } from "@repo/features/task-wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { MANAGER_SAID, writeManagerSaid } from "../agents/coder-host/manager-chat-row.js";
import {
  ACTION_RESULT_STATUS,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";

interface PageSandbox {
  readonly checkout: string;
  readonly readFile: (options: {
    readonly path: string;
  }) => PromiseLike<ReadableStream<Uint8Array> | null>;
}

interface ShowPageChat {
  readonly manager: Agent;
  readonly clientKey: Effect.Effect<string, StoreFailure, DatabaseServices>;
}

export interface PageToolBinding {
  readonly userId: string;
  readonly home: PageOwner;
  readonly sandbox?: () => Promise<PageSandbox>;
  readonly chat?: ShowPageChat | undefined;
}

export const SHOW_PAGE_REFUSAL = {
  UNREADABLE_PATH: `Not shown: give a title of at most ${PAGE_BOUNDS.MAX_TITLE_CHARS} characters and the \`path\` of the page's HTML file in your sandbox. Write the page as a file and pass its path; \`html\` is not taken.`,
  NO_SANDBOX: "Not shown: you have no sandbox to read a path from.",
  SECRET: "Not shown: that file holds secrets, such as a `.env`, and is never shown.",
  NO_FILE: "Not shown: no such file in your sandbox:",
  EMPTY: "Not shown: the page is empty.",
  TOO_LARGE: `Not shown: the page is larger than ${PAGE_BOUNDS.MAX_HTML_CHARS / 1024} KB. Inline less data, or load a library from cdnjs rather than inlining it.`,
  NO_PAGE:
    "Not shown: your workspace has no page with that id. Leave `page` out to make a new page, or name a page of your workspace.",
  NO_TASK: "Not shown: this task no longer exists.",
  NO_AGENT: "Not shown: you could not be found just now. The call may be made again.",
  NOT_POSTED:
    "Saved, but not posted to your chat just now. Show it again with `page` set to the id answered, to post it rather than make another page.",
  UNAVAILABLE: "Not shown: the page could not be saved just now. The call may be made again.",
} as const;

const CODER_SHOW_PAGE_INPUT = Schema.Struct({
  title: describeWire(
    pageTitleSchema,
    "What the page is, in a few words: its tab's name in the developer's side panel.",
  ),
  path: describeWire(
    Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(1_024)),
    "A file in your sandbox holding the page as one whole HTML document, relative to your working folder or absolute.",
  ),
  page: Schema.optionalKey(
    describeWire(
      wireUuidSchema,
      "The id a page you showed on this task answered with, to write its next version in its place. Leave it out to make a new page.",
    ),
  ),
});

const readCoderInput = readEither(CODER_SHOW_PAGE_INPUT);

const THEME_VARIABLES_SAID = Object.values(PAGE_THEME_VARIABLE)
  .map((variable) => `\`${variable}\``)
  .join(", ");

const PAGE_LAYOUT_WORDS =
  "It is drawn at its whole height on the transcript's own ground, and opens in the side panel: give " +
  "`html`, `body`, and the outermost element no background color, and add no outer card, border, banner title, " +
  "or side padding; a box that needs a ground of its own gets one inside. The body stands centered at reading width; " +
  "give an element that needs the room, such as a wide chart or a board of many columns, the class " +
  `\`${PAGE_WIDE_CLASS}\`, or the body itself for a page wide throughout. A wide flex row or grid ` +
  "centers what it holds unless it sets its own `justify-content`, and scrolls from its start where it overflows. " +
  "Draw with the app's theme, handed as CSS variables in its light or dark, " +
  `\`color-scheme\` set to match: ${THEME_VARIABLES_SAID}. ` +
  `Words on a \`${PAGE_THEME_VARIABLE.ACCENT}\` fill, such as a selected button or tag, take \`${PAGE_THEME_VARIABLE.ACCENT_FOREGROUND}\`. ` +
  `\`${PAGE_THEME_VARIABLE.ACCENT_TEXT}\` is accent-colored words on the page's own ground, never on \`${PAGE_THEME_VARIABLE.ACCENT}\`. ` +
  "Let the content set the height: no `vh` units or `height: 100%` on `html` or `body`, and a " +
  "chart a fixed height in pixels. ";

export const CODER_SHOW_PAGE_TOOL = {
  name: AGENT_TOOL.SHOW_PAGE,
  description:
    "Show the developer an interactive HTML page in your transcript, your task's, such as a chart, a table to " +
    "sort, a mockup, or a comparison to click through, when it says more than words would: one self-contained " +
    "HTML file in your sandbox, its scripts and styles inline and libraries only from https://cdnjs.cloudflare.com, " +
    "passed by its `path`. " +
    PAGE_LAYOUT_WORDS +
    "Make it read well on a phone: a viewport meta tag, a layout that reflows to one column, wide tables, code, " +
    "and charts that scroll inside their own box, and tap targets big enough for a finger. It runs sealed off: it cannot " +
    "fetch, post, open links or windows, store anything, or load images from the web, so put its " +
    "data in the page. Never put a secret in a page. Show the page or pictures of it with " +
    `\`${AGENT_TOOL.SHOW_MEDIA}\`, never both. Call it again with the \`page\` it answered to ` +
    "replace that page with a new version rather than making another.",
  inputSchema: CODER_SHOW_PAGE_INPUT,
} as const;

const MANAGER_SHOW_PAGE_TOOL = {
  ...CODER_SHOW_PAGE_TOOL,
  description: CODER_SHOW_PAGE_TOOL.description.replace(
    "in your transcript, your task's,",
    "in your chat, where it stands as a card that opens it,",
  ),
} as const;

export function showPageToolOf(manager: boolean) {
  return manager ? MANAGER_SHOW_PAGE_TOOL : CODER_SHOW_PAGE_TOOL;
}

export function showPageRejected(reason: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

const MAX_FILE_BYTES = PAGE_BOUNDS.MAX_HTML_CHARS * 4;

const readBoundedText = Effect.fnUntraced(function* (stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();

  return yield* Effect.gen(function* () {
    let text = "";
    let bytes = 0;

    while (true) {
      const next = yield* Effect.tryPromise(() => reader.read());

      if (next.done) return Option.some(text + decoder.decode());
      bytes += next.value.byteLength;

      if (bytes > MAX_FILE_BYTES) return Option.none<string>();
      text += decoder.decode(next.value, { stream: true });
    }
  }).pipe(Effect.ensuring(Effect.promise(() => reader.cancel().catch(() => undefined))));
});

function readPageFile(
  sandbox: NonNullable<PageToolBinding["sandbox"]>,
  path: string,
): Effect.Effect<Result.Result<string, string>> {
  return Effect.gen(function* () {
    const opened = yield* Effect.tryPromise(() => sandbox());
    const resolved = posix.resolve(opened.checkout, path);

    if (isSecretFile(resolved)) return Result.fail(SHOW_PAGE_REFUSAL.SECRET);
    const stream = yield* Effect.tryPromise(() => opened.readFile({ path: resolved }));

    if (stream === null) return Result.fail(`${SHOW_PAGE_REFUSAL.NO_FILE} ${path}`);
    const text = yield* readBoundedText(stream);

    return Option.match(text, {
      onNone: () => Result.fail(SHOW_PAGE_REFUSAL.TOO_LARGE),
      onSome: (html) => Result.succeed(html),
    });
  }).pipe(Effect.catch(() => Effect.succeed(Result.fail(SHOW_PAGE_REFUSAL.UNAVAILABLE))));
}

function htmlOf(
  binding: PageToolBinding,
  path: string,
): Effect.Effect<Result.Result<string, string>> {
  if (binding.sandbox === undefined)
    return Effect.succeed(Result.fail(SHOW_PAGE_REFUSAL.NO_SANDBOX));

  return readPageFile(binding.sandbox, path);
}

function htmlRefusal(html: string): string | undefined {
  if (html.trim() === "") return SHOW_PAGE_REFUSAL.EMPTY;

  return html.length > PAGE_BOUNDS.MAX_HTML_CHARS ? SHOW_PAGE_REFUSAL.TOO_LARGE : undefined;
}

function writeRefusal(home: PageOwner, page: string | undefined): string {
  if (page !== undefined) return SHOW_PAGE_REFUSAL.NO_PAGE;

  return home.kind === PAGE_OWNER.TASK ? SHOW_PAGE_REFUSAL.NO_TASK : SHOW_PAGE_REFUSAL.NO_AGENT;
}

function homeNamed(home: PageOwner | null) {
  if (home === null) return {};

  return home.kind === PAGE_OWNER.TASK ? { taskId: home.taskId } : { agentId: home.agentId };
}

function writeChatRow(
  chat: ShowPageChat,
  page: { readonly id: string; readonly title: string; readonly home: PageOwner },
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { manager } = chat;
    const workspace = yield* workspaceOf(manager.userId, manager.organizationId);
    const slug = Option.getOrUndefined(workspace)?.slug ?? manager.organizationId;

    const target = linkOf(
      page.home.kind === PAGE_OWNER.TASK
        ? { kind: LINK_DESTINATION.PAGE, taskId: page.home.taskId, pageId: page.id }
        : { kind: LINK_DESTINATION.PAGE, agentId: page.home.agentId, pageId: page.id },
      slug,
    );

    const written = yield* writeManagerSaid(manager, {
      clientKey: yield* chat.clientKey,
      text: mentionMarkdownLink(page.title, target),
      attachments: [],
    });

    return written.kind === MANAGER_SAID.KEPT ? Option.some(written.id) : Option.none();
  });
}

export function runShowPage(
  binding: PageToolBinding,
  input: UnparsedWireValue,
  shownBy: PageShower,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return Effect.gen(function* () {
    const read = readCoderInput(input);

    if (Result.isFailure(read)) return showPageRejected(SHOW_PAGE_REFUSAL.UNREADABLE_PATH);
    const { title, page } = read.success;
    const html = yield* htmlOf(binding, read.success.path);

    if (Result.isFailure(html)) return showPageRejected(html.failure);
    const refusal = htmlRefusal(html.success);

    if (refusal !== undefined) return showPageRejected(refusal);

    const write: PageWrite =
      page === undefined
        ? { title, html: html.success }
        : { title, html: html.success, pageId: page };

    const { userId, home } = binding;

    const written = yield* writePage(userId, home, write, shownBy).pipe(
      Effect.tapError(logStoreFailure),
      Effect.option,
    );

    if (Option.isNone(written)) return showPageRejected(SHOW_PAGE_REFUSAL.UNAVAILABLE);

    if (Option.isNone(written.value)) return showPageRejected(writeRefusal(home, page));
    const shown = written.value.value;

    const answer = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      page: { id: shown.id, version: shown.version, ...homeNamed(shown.home) },
    } satisfies WireRecord;

    if (binding.chat === undefined || shown.home === null) return answer;

    const row = yield* writeChatRow(binding.chat, { id: shown.id, title, home: shown.home }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

    return Option.match(row, {
      onNone: () => ({
        ...answer,
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: SHOW_PAGE_REFUSAL.NOT_POSTED,
      }),
      onSome: (messageId) => ({ ...answer, message_id: messageId }),
    });
  });
}
