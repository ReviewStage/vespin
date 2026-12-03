/**
 * pull-request-conversation.ts -- a pull request's conversation as a paged log under Instant surfaces: its newest page joined by id onto the entries held, and the entries past its cursor laid after them.
 *
 * Under Instant surfaces a Pull request tab reads its conversation in pages
 * (`conversation-pages.ts` on the service): each entry with its id, and the
 * newest page with a cursor, past which the next ask is answered only the
 * entries newer than the newest held, where every entry it names still
 * stands as it was read (`after`), or the newest page whole where any moved.
 * Both are laid through the kept-log (`kept-log.ts`): a whole page joined
 * onto the entries held by id, so no drawn entry moves or is drawn again,
 * and the entries past the cursor laid after them. Note that an answer read
 * in no pages, as one asked with the experiment off, carries no ids and
 * stands in place of what was held, as before.
 */

import type { ConversationEntry } from "@repo/features/agent-wire";
import type { RepositoryOverviewConversationAnswerView } from "@repo/features/pull-request-view";
import {
  type LogApply,
  type LogPage,
  type LogWindow,
  withNewestPage,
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
 * laid after those held (`withRowsPage`), the earlier count held standing;
 * a newest page read whole joined onto those held by id (`withNewestPage`),
 * held entries older than it standing and counted out of the earlier ones,
 * those among it it no longer carries let go, and a page that meets none
 * held taking their place; and an answer read in no pages, or over nothing
 * held in pages, standing as it came. None where it was read past a cursor
 * that does not join what is held (`conversationJoins`), so nothing is laid
 * out of place.
 */
export function conversationJoined(
  answer: ConversationAnswer,
  held: RepositoryOverviewConversationAnswerView | undefined,
): ConversationAnswer | undefined {
  const { pullRequest } = answer;

  if (pullRequest === null) return answer;
  const { after, ...read } = pullRequest;

  if (after !== undefined && !conversationJoins(answer, held)) return undefined;
  const stood = heldOf(held);
  const was = stood === undefined ? undefined : pageOf(stood);
  const page = pageOf(read);

  if (page === undefined || was === undefined || stood === undefined) {
    return after === undefined ? { ...answer, pullRequest: read } : undefined;
  }

  const window: LogWindow<EntryRow, string> = was;

  if (after !== undefined) {
    const { rows } = withRowsPage(window, page.rows, entriesApplied);

    return { ...answer, pullRequest: { ...read, conversation: rows, earlier: stood.earlier } };
  }

  const { rows } = withNewestPage(window, page, {
    apply: entriesApplied,
    dropsNewer: true,
    drawsGaps: false,
  });

  const first = page.rows[0];
  const olderHeld = first === undefined ? 0 : rows.findIndex((row) => row.id === first.id);
  const earlier = Math.max(0, read.earlier - Math.max(0, olderHeld));

  return { ...answer, pullRequest: { ...read, conversation: rows, earlier } };
}
