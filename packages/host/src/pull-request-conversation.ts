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

type ConversationAnswer = Exclude<
  RepositoryOverviewConversationAnswerView,
  { readonly failure: unknown }
>;

type Conversation = NonNullable<ConversationAnswer["pullRequest"]>;

type EntryRow = ConversationEntry & { readonly id: string };

function rowsOf(entries: readonly ConversationEntry[]): readonly EntryRow[] | undefined {
  const rows = entries.flatMap((entry) =>
    entry.id === undefined ? [] : [{ ...entry, id: entry.id }],
  );

  return rows.length === entries.length ? rows : undefined;
}

function pageOf(conversation: Conversation): LogPage<EntryRow, string> | undefined {
  const rows = rowsOf(conversation.conversation);
  const first = rows?.[0];

  if (rows === undefined) return undefined;

  return conversation.earlier > 0 && first !== undefined ? { rows, before: first.id } : { rows };
}

function heldOf(
  held: RepositoryOverviewConversationAnswerView | undefined,
): Conversation | undefined {
  return held === undefined || "failure" in held ? undefined : (held.pullRequest ?? undefined);
}

const entriesApplied: LogApply<EntryRow> = (held, page) => {
  const carried = new Map(page.map((row) => [row.id, row]));
  const ids = new Set(held.map((row) => row.id));

  const laid = held.map((row) => {
    const now = carried.get(row.id);

    return now === undefined || JSON.stringify(now) === JSON.stringify(row) ? row : now;
  });

  return [...laid, ...page.filter((row) => !ids.has(row.id))];
};

export function conversationJoins(
  answer: RepositoryOverviewConversationAnswerView,
  held: RepositoryOverviewConversationAnswerView | undefined,
): boolean {
  if ("failure" in answer || answer.pullRequest?.after === undefined) return true;
  const entries = heldOf(held)?.conversation;

  return entries?.at(-1)?.id === answer.pullRequest.after;
}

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
