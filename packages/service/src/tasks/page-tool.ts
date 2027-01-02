import { posix } from "node:path";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readPageById, writePage } from "@repo/database/models/task-pages";
import { AGENT_TOOL } from "@repo/features/agent-tools";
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
import { failureKind } from "@repo/runtime/effect";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { type AgentViewer, holderRefusal, pageHolder, SIDE_USE } from "../agents/answer-reach.js";
import {
  ACTION_RESULT_STATUS,
  type UnparsedWireValue,
  type WireRecord,
  wireUuidSchema,
} from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { viewportHeightIn } from "./page-viewport-height.js";

interface PageSandbox {
  readonly checkout: string;
  readonly readFile: (options: {
    readonly path: string;
  }) => PromiseLike<ReadableStream<Uint8Array> | null>;
}

export interface PageToolBinding {
  readonly userId: string;
  readonly home: PageOwner;
  readonly viewer?: AgentViewer;
  readonly sandbox: () => Promise<PageSandbox>;
}

export const SHOW_PAGE_REFUSAL = {
  UNREADABLE_PATH: `Not shown: give a title of at most ${PAGE_BOUNDS.MAX_TITLE_CHARS} characters and the \`path\` of the page's HTML file in your sandbox. Write the page as a file and pass its path; \`html\` is not taken.`,
  SECRET: "Not shown: that file holds secrets, such as a `.env`, and is never shown.",
  NO_FILE: "Not shown: no such file in your sandbox:",
  UNREAD:
    "Not shown: the file could not be read from your sandbox. The call may be made again. File:",
  EMPTY: "Not shown: the page is empty.",
  TOO_LARGE: `Not shown: the page is larger than ${PAGE_BOUNDS.MAX_HTML_CHARS / 1024} KB. Inline less data, or load a library from cdnjs rather than inlining it.`,
  VIEWPORT_HEIGHT:
    "Not shown: the page's frame grows to fit its content, so a height set from the viewport grows without end or clips. Remove every `vh`, `dvh`, `svh`, `lvh`, `vb`, `dvb`, `svb`, and `lvb` length, and let the content set the height or give a fixed pixel height. Found:",
  NO_PAGE:
    "Not shown: your workspace has no page with that id. Leave `page` out to make a new page, or name a page of your workspace.",
  NO_TASK: "Not shown: this task no longer exists.",
  NO_AGENT: "Not shown: you could not be found just now. The call may be made again.",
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
  .filter((variable) => variable !== PAGE_THEME_VARIABLE.SCROLLBAR)
  .map((variable) => `\`${variable}\``)
  .join(", ");

const PAGE_AUTHORING_WORDS =
  "Lead with the verdict or takeaway so the reader gets it in 30 seconds. " +
  "Prefer a visual, comparison, or table over long prose, and tuck deep evidence into `<details>` or tabs. " +
  "Plain semantic HTML (`h1`–`h4`, `table`, `<details>`, `blockquote`, `code`, `pre`, `a`, `mark`) is styled " +
  "in the app's light and dark theme out of the box in a low-priority `@layer`, so skip CSS boilerplate unless " +
  "you want custom layout or visuals—your own `<style>` overrides anything. " +
  "That layer sets `img, svg { max-width: 100%; height: auto }`, so give an SVG inside a zero-width or positioned " +
  "box `max-width: none`, or it can shrink to nothing. ";

const PAGE_LAYOUT_WORDS =
  "It renders at its whole height on the transcript's ground and opens in the side panel: keep `html` and `body` " +
  "transparent with no outer card, border, or side padding, and no `vh` units or `height: 100%` (give charts a " +
  `fixed pixel height). Add \`class="${PAGE_WIDE_CLASS}"\` to wide elements—or \`body\`—to break past reading width; ` +
  `the host already injects the full-width breakout CSS for \`.${PAGE_WIDE_CLASS}\`, so just add the class and do not ` +
  `write custom \`.${PAGE_WIDE_CLASS}\` breakout rules (\`100vw\`, \`margin-left: 50%\`, \`translateX(-50%)\`). ` +
  `Theme CSS variables (with \`color-scheme\` set): ${THEME_VARIABLES_SAID}. ` +
  `Use \`${PAGE_THEME_VARIABLE.ACCENT_FOREGROUND}\` on \`${PAGE_THEME_VARIABLE.ACCENT}\` fills, and ` +
  `\`${PAGE_THEME_VARIABLE.ACCENT_TEXT}\` for accent text on the page ground. `;

export const CODER_SHOW_PAGE_TOOL = {
  name: AGENT_TOOL.SHOW_PAGE,
  description:
    "Show the developer an interactive HTML page in your transcript, your task's, such as a chart, a table to " +
    "sort, a mockup, or a comparison to click through, when it says more than words would: one self-contained " +
    "HTML file in your sandbox, its scripts and styles inline and libraries only from https://cdnjs.cloudflare.com, " +
    "passed by its `path`. " +
    PAGE_AUTHORING_WORDS +
    PAGE_LAYOUT_WORDS +
    "Make it read well on a phone: reflow to one column, keep wide elements scrolling in their own box, and use " +
    "finger-sized tap targets. It runs sealed off: it cannot fetch, post, open links or windows, store anything, " +
    "or load images from the web, so inline its data. Never put a secret in a page. Show the page or pictures of " +
    `it with \`${AGENT_TOOL.SHOW_MEDIA}\`, never both. Call it again with the \`page\` it answered to ` +
    "replace that page with a new version rather than making another. Each heading takes an `id`: yours, in letters, digits, " +
    "`-`, and `_`, or its words lowercased with punctuation dropped and spaces as hyphens (a repeat adds `-1`, `-2`), so link a section " +
    "as the page's link plus `#<id>`.",
  inputSchema: CODER_SHOW_PAGE_INPUT,
} as const;

const MANAGER_SHOW_PAGE_TOOL = {
  ...CODER_SHOW_PAGE_TOOL,
  description:
    CODER_SHOW_PAGE_TOOL.description.replace(
      "in your transcript, your task's,",
      "saved on you (it posts no message of its own),",
    ) +
    ` Link it in \`${AGENT_TOOL.SEND_TO_USER}\` where it belongs so people can open it, or share its id with another agent via \`${AGENT_TOOL.MESSAGE_AGENT}\`.`,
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
  sandbox: PageToolBinding["sandbox"],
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
  }).pipe(
    Effect.tapError(({ cause }) =>
      Effect.logWarning(`a page's file could not be read: ${failureKind(cause)}`),
    ),
    Effect.catch(() => Effect.succeed(Result.fail(`${SHOW_PAGE_REFUSAL.UNREAD} ${path}`))),
  );
}

function htmlRefusal(html: string): string | undefined {
  if (html.trim() === "") return SHOW_PAGE_REFUSAL.EMPTY;

  if (html.length > PAGE_BOUNDS.MAX_HTML_CHARS) return SHOW_PAGE_REFUSAL.TOO_LARGE;
  const height = viewportHeightIn(html);

  return height === undefined ? undefined : `${SHOW_PAGE_REFUSAL.VIEWPORT_HEIGHT} \`${height}\``;
}

function writeRefusal(home: PageOwner, page: string | undefined): string {
  if (page !== undefined) return SHOW_PAGE_REFUSAL.NO_PAGE;

  return home.kind === PAGE_OWNER.TASK ? SHOW_PAGE_REFUSAL.NO_TASK : SHOW_PAGE_REFUSAL.NO_AGENT;
}

function homeNamed(home: PageOwner | null) {
  if (home === null) return {};

  return home.kind === PAGE_OWNER.TASK ? { taskId: home.taskId } : { agentId: home.agentId };
}

const pageShut = (userId: string, viewer: AgentViewer, page: string) =>
  Effect.gen(function* () {
    const found = yield* readPageById(yield* memberDb(userId), page, undefined);

    if (Option.isNone(found)) return SHOW_PAGE_REFUSAL.NO_PAGE;

    return yield* holderRefusal(
      viewer,
      pageHolder(found.value.home),
      SIDE_USE.WRITE,
      SHOW_PAGE_REFUSAL.NO_PAGE,
    );
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(SHOW_PAGE_REFUSAL.UNAVAILABLE)),
  );

export function runShowPage(
  binding: PageToolBinding,
  input: UnparsedWireValue,
  shownBy: PageShower,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return Effect.gen(function* () {
    const read = readCoderInput(input);

    if (Result.isFailure(read)) return showPageRejected(SHOW_PAGE_REFUSAL.UNREADABLE_PATH);
    const { title, page } = read.success;

    if (page !== undefined && binding.viewer !== undefined) {
      const shut = yield* pageShut(binding.userId, binding.viewer, page);

      if (shut !== undefined) return showPageRejected(shut);
    }

    const html = yield* readPageFile(binding.sandbox, read.success.path);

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

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      page: { id: shown.id, version: shown.version, ...homeNamed(shown.home) },
    } satisfies WireRecord;
  });
}
