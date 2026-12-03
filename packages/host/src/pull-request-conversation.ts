/**
 * pull-request-conversation.ts -- a pull request's conversation as a paged log under Instant surfaces: its newest page joined by id onto the entries held, and the entries past its cursor laid after them.
 *
 * Under Instant surfaces a Pull request tab reads its conversation in pages
 * (`conversation-pages.ts` on the service): each entry with its id, and the
 * newest page with a cursor, past which the next ask is answered only the
 * entries newer than the newest held, where every entry it names still
 * stands as it was read (`after`), or the newest page whole where any moved.
 * Both are laid through the kept-log (`kept-log.ts`): the entries past the
 * cursor laid after those held, so no drawn entry moves, and a whole page
 * joined by id in place of them, so one it carries unchanged is not drawn
 * again. Note that an answer read
 * in no pages, as one asked with the experiment off, carries no ids and
 * stands in place of what was held, as before.
 *
 * The pages older than those held are read as a reader scrolls to the
 * conversation's top (`conversationOlderLaid`), each laid below the entries
 * held (`withOlderPage`), so no drawn entry moves, and only while they still
 * begin at the entry it was read below. Note that the service counts the
 * entries earlier than a page read past a cursor from where that cursor's
 * page began, so where older pages are held below it, those held there are
 * taken off its count (`runFrom`).
 */

import type { ConversationEntry } from "@repo/features/agent-wire";
import type { RepositoryOverviewConversationAnswerView } from "@repo/features/pull-request-view";
import {
  type LogApply,
  type LogPage,
  type LogWindow,
  withNewestPage,
  withOlderPage,
  withRowsPage,
} from "./kept-log.js";

/** A conversation answered, the failure ruled out. */
type ConversationAnswer = Exclude<
  RepositoryOverviewConversationAnswerView,
  { readonly failure: unknown }
>;

type Conversation = NonNullable<ConversationAnswer["pullRequest"]>;

/** An entry as the log holds it, known by its id. */
type EntryRow = ConversationEntry & { readonly id: string };

/** Each of `entries` as a row of the log; none where any lacks an id, as one read in no pages. */
function rowsOf(entries: readonly ConversationEntry[]): readonly EntryRow[] | undefined {
  const rows = entries.flatMap((entry) =>
    entry.id === undefined ? [] : [{ ...entry, id: entry.id }],
  );

  return rows.length === entries.length ? rows : undefined;
}

/** The conversation held as a page of the log: its entries, and where older than them is read where earlier ones stand. */
function pageOf(conversation: Conversation): LogPage<EntryRow, string> | undefined {
  const rows = rowsOf(conversation.conversation);
  const first = rows?.[0];

  if (rows === undefined) return undefined;

  return conversation.earlier > 0 && first !== undefined ? { rows, before: first.id } : { rows };
}

/** The conversation's held entries, `held` where it holds them by id. */
function heldOf(
  held: RepositoryOverviewConversationAnswerView | undefined,
): Conversation | undefined {
  return held === undefined || "failure" in held ? undefined : (held.pullRequest ?? undefined);
}

/** Each entry a page carries over the one held under its id, which stands where nothing in it changed, so a drawn entry keeps its identity; then the rest, oldest first. */
const entriesApplied: LogApply<EntryRow> = (held, page) => {
  const carried = new Map(page.map((row) => [row.id, row]));
  const ids = new Set(held.map((row) => row.id));

  const laid = held.map((row) => {
    const now = carried.get(row.id);

    return now === undefined || JSON.stringify(now) === JSON.stringify(row) ? row : now;
  });

  return [...laid, ...page.filter((row) => !ids.has(row.id))];
};

/** Whether `answer`, read past a cursor, joins `held`: the entry it follows is the newest held, so the entries it carries lay after every one held. */
export function conversationJoins(
  answer: RepositoryOverviewConversationAnswerView,
  held: RepositoryOverviewConversationAnswerView | undefined,
): boolean {
  if ("failure" in answer || answer.pullRequest?.after === undefined) return true;
  const entries = heldOf(held)?.conversation;

  return entries?.at(-1)?.id === answer.pullRequest.after;
}

/**
 * `answer` laid over the conversation `held`: entries read past a cursor
 * laid after those held (`withRowsPage`), with the service's earlier count,
 * since the cursor still vouches for every entry held and the count is all
 * that moves below them; a newest page read whole joined onto those held by
 * id (`withNewestPage`), but read as the whole conversation, so it stands in
 * place of every entry held, those older than it among them, since a page is
 * answered whole only where the service could no longer vouch for what is
 * held; and an answer read in no pages, or over nothing held in pages,
 * standing as it came. Note that an entry the page carries unchanged keeps
 * the identity held, so it is not drawn again. None where it was read past a
 * cursor that does not join what is held (`conversationJoins`), so nothing is
 * laid out of place. Note that where older pages are held below the entry
 * the newest run began at (`runFrom`), the entries held below it are taken
 * off the service's earlier count, which counts from there.
 */
export function conversationJoined(
  answer: ConversationAnswer,
  held: RepositoryOverviewConversationAnswerView | undefined,
  runFrom?: string,
): ConversationAnswer | undefined {
  const { pullRequest } = answer;

  if (pullRequest === null) return answer;
  const { after, ...read } = pullRequest;

  if (after !== undefined && !conversationJoins(answer, held)) return undefined;
  const stood = heldOf(held);
  const was = stood === undefined ? undefined : pageOf(stood);
  const page = pageOf(read);

  if (page === undefined || was === undefined) {
    return after === undefined ? { ...answer, pullRequest: read } : undefined;
  }

  const window: LogWindow<EntryRow, string> = was;

  // Note that a page read whole is laid as the log's start, so it lets go of every entry held outside it.
  const { rows } =
    after === undefined
      ? withNewestPage(
          window,
          { rows: page.rows },
          { apply: entriesApplied, dropsNewer: true, drawsGaps: false },
        )
      : withRowsPage(window, page.rows, entriesApplied);

  const below =
    after === undefined || runFrom === undefined
      ? -1
      : was.rows.findIndex((row) => row.id === runFrom);

  const earlier = below > 0 ? Math.max(0, read.earlier - below) : read.earlier;

  return { ...answer, pullRequest: { ...read, conversation: rows, earlier } };
}

/**
 * The conversation `held` with the page `older`, read below the entry
 * `before`, laid before its entries (`withOlderPage`), those it holds
 * already left out, and the count of the entries earlier still the page's;
 * none where nothing is held in pages, or its entries no longer begin at
 * `before`, as once a whole newest page took their place, so no gap is left.
 */
export function conversationOlderLaid(
  held: RepositoryOverviewConversationAnswerView | undefined,
  before: string,
  older: ConversationAnswer,
): RepositoryOverviewConversationAnswerView | undefined {
  const stood = heldOf(held);
  const was = stood === undefined ? undefined : pageOf(stood);
  const read = older.pullRequest;
  const rows = read === null ? undefined : rowsOf(read.conversation);

  if (held === undefined || "failure" in held || stood === undefined || was === undefined) {
    return undefined;
  }

  if (read === null || rows === undefined) return undefined;
  const first = rows[0];

  const laid = withOlderPage(
    was,
    before,
    read.earlier > 0 && first !== undefined ? { rows, before: first.id } : { rows },
  );

  return laid === undefined
    ? undefined
    : { ...held, pullRequest: { ...stood, conversation: laid.rows, earlier: read.earlier } };
}
