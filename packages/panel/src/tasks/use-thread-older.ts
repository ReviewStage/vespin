/**
 * use-thread-older.ts -- an Inbox thread's messages older than those the account's items carry of it, read a page at a time as the reader nears the earliest drawn, under Instant surfaces.
 *
 * The account's items carry a thread's newest `MAX_MESSAGES_READ` messages,
 * its first, and its open ask. Behind Instant surfaces a thread carrying
 * more than its newest run holds older ones below it, read through the host
 * (`AGENTS_INBOX_THREAD_OLDER`) below the oldest of that run, then below the
 * oldest page read, until a page says nothing older stands. The pages are
 * held by the thread that drew them, and laid among its messages by the
 * thread's own order (`threadWithOlder`), so each lands between the first
 * message and those drawn after it and none drawn moves. A message the
 * newest run lets go as a reply lands is kept among them, so no message
 * goes unread between the pages and the run.
 */

import type { AgentInboxThreadOlderAnswer } from "@repo/features/agent-view";
import { INBOX_BOUNDS, type InboxMessage, inboxThreadOrder } from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { useCallback, useEffect, useRef, useState } from "react";
import { askAct } from "../act.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/** The older messages of a thread as it draws them, and its ask of the next page. */
export interface ThreadOlder {
  /** The messages read older than those the thread carries, oldest first. */
  readonly messages: readonly InboxMessage[];
  /** Asks the next page; none where nothing older stands to read, or the experiment is off. */
  readonly load: (() => void) | undefined;
  /** Asks the page again once its ask failed, as Try again does. */
  readonly retry: () => void;
  readonly loading: boolean;
  readonly failed: boolean;
}

/** The pages a thread read: its item, their messages, oldest first, and where the next is read; none where nothing older stands. */
interface OlderHeld {
  readonly itemId: string;
  readonly messages: readonly InboxMessage[];
  readonly before: string | undefined;
}

/** Where an ask of a page stands. */
const OLDER_ASK = {
  READING: "reading",
  FAILED: "failed",
} as const;

type OlderAskStanding = (typeof OLDER_ASK)[keyof typeof OLDER_ASK];

/** One ask of a page: the thread, the message it was read below, and where it stands. */
interface OlderAsk {
  readonly itemId: string;
  readonly before: string;
  readonly standing: OlderAskStanding;
}

const NONE: readonly InboxMessage[] = [];

/** The oldest message of the newest run `thread` carries, below which older ones may stand; none where it carries no more than that run, so it holds the thread whole. */
function runStartOf(thread: readonly InboxMessage[]): InboxMessage | undefined {
  return thread.length > INBOX_BOUNDS.MAX_MESSAGES_READ
    ? thread[thread.length - INBOX_BOUNDS.MAX_MESSAGES_READ]
    : undefined;
}

/** `held` and `more` as one run, each message once, oldest first. */
function joined(
  held: readonly InboxMessage[],
  more: readonly InboxMessage[],
): readonly InboxMessage[] {
  const ids = new Set(held.map((message) => message.id));

  return [...held, ...more.filter((message) => !ids.has(message.id))].toSorted(inboxThreadOrder);
}

/** A thread's messages with the older ones read among them, each once, in the thread's order, so each older one lands below every message drawn after the first. */
export function threadWithOlder(
  thread: readonly InboxMessage[],
  older: readonly InboxMessage[],
): readonly InboxMessage[] {
  return older.length === 0 ? thread : joined(thread, older);
}

/** The older messages of the thread of `itemId`, `thread` as the account's items carry it, read where Instant surfaces is on in its workspace, `workspaceId`. */
export function useThreadOlder(
  itemId: string | undefined,
  workspaceId: string | undefined,
  thread: readonly InboxMessage[],
): ThreadOlder {
  const on = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const [held, setHeld] = useState<OlderHeld | undefined>(undefined);
  const [asked, setAsked] = useState<OlderAsk | undefined>(undefined);
  // The ask out, read by a press in the same tick as another, before the state that holds it is drawn.
  const out = useRef<OlderAsk | undefined>(undefined);
  const before = useRef(thread);
  const mine = held?.itemId === itemId ? held : undefined;
  const start = runStartOf(thread);
  const cursor = mine === undefined ? start?.id : mine.before;

  // Note that a message the newest run let go as a reply landed is kept with the pages, older than the run's start, so none goes unread between them, as is one let go while the first page is out, which then lands below it; one gone from within the run, as one withdrawn, is not.
  useEffect(() => {
    const was = before.current;
    before.current = thread;

    if (start === undefined || was === thread || itemId === undefined) return;
    const first = out.current;

    const pending =
      first !== undefined && first.itemId === itemId && first.standing === OLDER_ASK.READING
        ? { itemId, messages: NONE, before: first.before }
        : undefined;

    const base = mine ?? pending;

    if (base === undefined) return;
    const carried = new Set(thread.map((message) => message.id));

    const left = was.filter(
      (message) => !carried.has(message.id) && inboxThreadOrder(message, start) < 0,
    );

    if (left.length > 0) setHeld({ ...base, messages: joined(base.messages, left) });
  }, [thread, mine, start, itemId]);

  const ask = useCallback(
    (again: boolean) => {
      if (!on || itemId === undefined || cursor === undefined) return;

      const held = out.current;

      if (held?.before === cursor && (held.standing !== OLDER_ASK.FAILED || !again)) return;
      const asking: OlderAsk = { itemId, before: cursor, standing: OLDER_ASK.READING };
      out.current = asking;
      setAsked(asking);

      const failed = () => {
        if (out.current !== asking) return;
        const next = { ...asking, standing: OLDER_ASK.FAILED };
        out.current = next;
        setAsked(next);
      };

      // Note that a page that landed moves the cursor past the ask, which lets it go.
      const landed = (answer: AgentInboxThreadOlderAnswer) => {
        if (out.current !== asking) return;

        if ("failure" in answer) {
          failed();

          return;
        }

        setHeld((was) => {
          const kept = was?.itemId === itemId ? was.messages : NONE;
          const oldest = answer.messages[0]?.id;

          return {
            itemId,
            messages: joined(kept, answer.messages),
            before: answer.older && oldest !== undefined ? oldest : undefined,
          };
        });
      };

      askAct(ACT_KIND.AGENTS_INBOX_THREAD_OLDER, { itemId, before: cursor }).then(landed, failed);
    },
    [on, itemId, cursor],
  );

  const load = useCallback(() => ask(false), [ask]);
  const retry = useCallback(() => ask(true), [ask]);
  const here = on && asked?.itemId === itemId && asked?.before === cursor ? asked : undefined;

  return {
    messages: on ? (mine?.messages ?? NONE) : NONE,
    load: on && cursor !== undefined ? load : undefined,
    retry,
    loading: here?.standing === OLDER_ASK.READING,
    failed: here?.standing === OLDER_ASK.FAILED,
  };
}
