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

/**
 * page-tool.ts -- `show_page`, every agent's one tool for a page: an interactive HTML document shown in the developer's side panel, its task's.
 *
 * A page is one self-contained HTML document, its scripts and styles inline
 * or from cdnjs, which the Mac draws in a sandbox that reaches no network
 * (`apps/desktop/src/main/window/page-protocol.ts`). A coding agent, which
 * builds pages as files, names one in its sandbox as `path`, read here
 * through the same door its own file tools reach the sandbox by, bounded and
 * never read whole past the bound. Naming a page shown before writes its next version, and naming
 * none makes a new page, so an agent revises a page rather than piling up
 * copies of it. The answer carries the page's id and version, and the id of
 * the task it stands on, which its link is built from
 * (`../agents/link-rule.ts`), and never the HTML, which the model wrote and
 * need not read again.
 *
 * A Manager stands on no task, so a page it shows stands on the Manager
 * itself, read by whoever may open it, and where it shows the page in its own
 * transcript, the page lands in its chat as a row of its own, as a set
 * `show_media` shows does (`../agents/coder-host/show-media.ts`): the page's
 * link alone, which the chat draws as the page's card, and which a client
 * that knows no card draws as a link to it. The answer names that row's id.
 *
 * Note that the account and the owner the page stands on are the binding the
 * service built from the conversation, never an argument. Every outcome is a result the model reads, never a failure of the
 * call, and a refusal says how to mend the call.
 */

/** A sandbox as the tool reads a page from it: where its checkout stands, which a relative path is read from, and one file read as a stream of bytes, or nothing where there is no file. */
interface PageSandbox {
  readonly checkout: string;
  readonly readFile: (options: {
    readonly path: string;
  }) => PromiseLike<ReadableStream<Uint8Array> | null>;
}

/** The Manager whose chat a page it shows lands in, and the key its call runs under, which keys the page's row. */
interface ShowPageChat {
  readonly manager: Agent;
  readonly clientKey: Effect.Effect<string, StoreFailure, DatabaseServices>;
}

/** Where a call's page is written: the account and the owner that the service bound, for an agent with one its sandbox, opened on first use, and the chat the page lands in, where a Manager shows it in its own transcript. */
export interface PageToolBinding {
  readonly userId: string;
  readonly owner: PageOwner;
  readonly sandbox?: () => Promise<PageSandbox>;
  readonly chat?: ShowPageChat | undefined;
}

/** Why a call showed nothing, in words the model can act on. */
export const SHOW_PAGE_REFUSAL = {
  UNREADABLE_PATH: `Not shown: give a title of at most ${PAGE_BOUNDS.MAX_TITLE_CHARS} characters and the \`path\` of the page's HTML file in your sandbox. Write the page as a file and pass its path; \`html\` is not taken.`,
  NO_SANDBOX: "Not shown: you have no sandbox to read a path from.",
  SECRET: "Not shown: that file holds secrets, such as a `.env`, and is never shown.",
  NO_FILE: "Not shown: no such file in your sandbox:",
  EMPTY: "Not shown: the page is empty.",
  TOO_LARGE: `Not shown: the page is larger than ${PAGE_BOUNDS.MAX_HTML_CHARS / 1024} KB. Inline less data, or load a library from cdnjs rather than inlining it.`,
  NO_PAGE:
    "Not shown: this task has no page with that id. Leave `page` out to make a new page, or name one you showed on this task.",
  NO_TASK: "Not shown: this task no longer exists.",
  NOT_POSTED:
    "Saved, but not posted to your chat just now. Show it again with `page` set to the id answered, to post it rather than make another page.",
  NO_MANAGER_PAGE:
    "Not shown: you have no page with that id. Leave `page` out to make a new page, or name one you showed.",
  UNAVAILABLE: "Not shown: the page could not be saved just now. The call may be made again.",
} as const;

/** An agent's input: the page is always a file in its sandbox, so `path` is required and there is no `html`. */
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

/** Each variable a page may draw with, by its name, as an agent is told them. */
const THEME_VARIABLES_SAID = Object.values(PAGE_THEME_VARIABLE)
  .map((variable) => `\`${variable}\``)
  .join(", ");

/**
 * How a page is laid out to stand in the transcript it is drawn in, as T3
 * Code tells its agents of an inline render: on the transcript's own ground
 * in the app's theme (`@repo/features/page-theme`), as tall as its content.
 */
const PAGE_LAYOUT_WORDS =
  "It is drawn at its whole height on the transcript's own ground, and opens in the side panel: give " +
  "`html`, `body`, and the outermost element no background color, and add no outer card, border, banner title, " +
  "or side padding; a box that needs a ground of its own gets one inside. The body stands centered at reading width; " +
  "give an element that needs the room, such as a wide chart or a board of many columns, the class " +
  `\`${PAGE_WIDE_CLASS}\`, or the body itself for a page wide throughout. A wide flex row or grid ` +
  "centers what it holds unless it sets its own `justify-content`, and scrolls from its start where it overflows. " +
  "Draw with the app's theme, handed as CSS variables in its light or dark, " +
  `\`color-scheme\` set to match: ${THEME_VARIABLES_SAID}. ` +
  "Let the content set the height: no `vh` units or `height: 100%` on `html` or `body`, and a " +
  "chart a fixed height in pixels. ";

/** The tool as an agent is offered it: its name, its words, and its input schema, the page named by `path` alone. */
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

/**
 * The tool as a Manager is offered it: the coder's, but for where the page
 * stands, since a Manager stands on no task and shows its pages in its chat.
 */
const MANAGER_SHOW_PAGE_TOOL = {
  ...CODER_SHOW_PAGE_TOOL,
  description: CODER_SHOW_PAGE_TOOL.description.replace(
    "in your transcript, your task's,",
    "in your chat, where it stands as a card that opens it,",
  ),
} as const;

/** The tool as an agent is offered it: a Manager's where it is one, else the coder's. */
export function showPageToolOf(manager: boolean) {
  return manager ? MANAGER_SHOW_PAGE_TOOL : CODER_SHOW_PAGE_TOOL;
}

/** A call that showed nothing, and why. */
export function showPageRejected(reason: string): WireRecord {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

/** The most bytes a page's file is read to: its bound in characters, at the most bytes UTF-8 spends on one. */
const MAX_FILE_BYTES = PAGE_BOUNDS.MAX_HTML_CHARS * 4;

/**
 * The stream read whole as text, or nothing where it runs past the bound.
 * The reader is canceled however the read ends, so a stream refused, or
 * one that failed mid-way, holds nothing open behind it.
 */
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

/**
 * The page's HTML at the path, read from the agent's sandbox, or the one
 * sentence refusing it. A path is resolved from the sandbox's checkout:
 * inside it when relative, as written when absolute.
 */
function readPageFile(
  sandbox: NonNullable<PageToolBinding["sandbox"]>,
  path: string,
): Effect.Effect<Result.Result<string, string>> {
  return Effect.gen(function* () {
    const opened = yield* Effect.tryPromise(() => sandbox());
    // Note that the rule reads the path as resolved, because `x/.env/.` names the `.env` it spells around.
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

/** The page's HTML as read from the path the call names; the refusal where there is no sandbox or the file does not read. */
function htmlOf(
  binding: PageToolBinding,
  path: string,
): Effect.Effect<Result.Result<string, string>> {
  if (binding.sandbox === undefined)
    return Effect.succeed(Result.fail(SHOW_PAGE_REFUSAL.NO_SANDBOX));

  return readPageFile(binding.sandbox, path);
}

/** Why HTML read from a file cannot be a page's: empty, or past the bound in characters. */
function htmlRefusal(html: string): string | undefined {
  if (html.trim() === "") return SHOW_PAGE_REFUSAL.EMPTY;

  return html.length > PAGE_BOUNDS.MAX_HTML_CHARS ? SHOW_PAGE_REFUSAL.TOO_LARGE : undefined;
}

/** Why a write that found nothing showed nothing: it named no page of the owner where it named one, else the owner is gone. */
function writeRefusal(owner: PageOwner, page: string | undefined): string {
  if (owner.kind === PAGE_OWNER.MANAGER) {
    return page === undefined ? SHOW_PAGE_REFUSAL.UNAVAILABLE : SHOW_PAGE_REFUSAL.NO_MANAGER_PAGE;
  }

  return page === undefined ? SHOW_PAGE_REFUSAL.NO_TASK : SHOW_PAGE_REFUSAL.NO_PAGE;
}

/**
 * The page written to the Manager's chat as a row of its own, before the
 * call answers: its link alone, under its title, in the workspace the
 * Manager stands in, so the chat draws it as the page's card. The row's
 * id; nothing where it was not kept.
 */
function writeChatRow(
  chat: ShowPageChat,
  page: { readonly id: string; readonly title: string },
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { manager } = chat;
    const workspace = yield* workspaceOf(manager.userId, manager.organizationId);
    const slug = Option.getOrUndefined(workspace)?.slug ?? manager.organizationId;

    const target = linkOf(
      { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId: page.id },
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

/** One call of `show_page` on what the service bound the page to, by the agent that makes it, answered as the result the model reads. */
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

    const { userId, owner } = binding;

    const written = yield* writePage(userId, owner, write, shownBy).pipe(
      Effect.tapError(logStoreFailure),
      Effect.option,
    );

    if (Option.isNone(written)) return showPageRejected(SHOW_PAGE_REFUSAL.UNAVAILABLE);

    if (Option.isNone(written.value)) return showPageRejected(writeRefusal(owner, page));
    const { id, version } = written.value.value;

    if (owner.kind === PAGE_OWNER.TASK) {
      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        page: { id, version, taskId: owner.taskId },
      } satisfies WireRecord;
    }

    const answer = {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      page: { id, version, managerId: owner.managerId },
    } satisfies WireRecord;

    if (binding.chat === undefined) return answer;

    const row = yield* writeChatRow(binding.chat, { id, title }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => Option.none<string>()),
    );

    // Note that the page stands saved whatever became of its row, so a row not written still answers the page, for the call made again to revise it rather than make another.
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
