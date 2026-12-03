/**
 * use-thread-older.ts -- an Inbox thread's messages older than those the account's items carry of it, held by the host and read a page at a time as the reader nears the earliest drawn, under Instant surfaces.
 *
 * The account's items carry a thread's newest `MAX_MESSAGES_READ` messages,
 * its first, and its open ask. Behind Instant surfaces in the thread's
 * workspace a thread carrying more than its newest run holds its earlier
 * pages in the host (`inboxThreadOlderQuery`, `@repo/host`'s
 * `inbox-thread-older.ts`), which keeps them across a launch, so a thread
 * opened again draws them at once. A page is asked through the host
 * (`AGENTS_INBOX_THREAD_OLDER`) below the oldest message drawn, and laid on
 * the held pages as it lands. They are drawn among the thread's messages
 * by its own order (`inboxThreadWithOlder`), so each lands between the
 * first message and those drawn after it and none drawn moves.
 *
 * They are drawn only while they join beneath the carried run
 * (`inboxThreadOlderDrawn`). As a reply lands and the run slides on, the
 * messages it let go are laid among them at once, and the host is told
 * (`AGENTS_INBOX_THREAD_OLDER_SLID`), so none goes unread between the pages
 * and the run. Where the run jumps past every message it carried, as after
 * a stretch offline, or a message carried outside it, as an open ask pinned
 * there, leaves it, the pages are no longer drawn and are read again from
 * the run's new start, so none is missed or drawn stale.
 */

import type { AgentInboxThreadOlderAnswer } from "@repo/features/agent-view";
import {
  INBOX_OLDER_ASK,
  type InboxMessage,
  type InboxOlderAsk,
  type InboxOlderAskStanding,
  type InboxThreadSlides,
  inboxOlderAskHeldOff,
  inboxThreadOlderDrawn,
  inboxThreadOlderOrReading,
  inboxThreadOlderWithSlides,
  inboxThreadSlideOf,
  inboxThreadSlidesWith,
} from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { inboxThreadOlderQuery, useHeld } from "../live-reads.js";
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

/** The carried thread a window last drew, and the slides it saw beneath the held pages since. */
interface Seen {
  readonly itemId: string | undefined;
  readonly thread: readonly InboxMessage[];
  readonly slides: InboxThreadSlides | undefined;
}

const NONE: readonly InboxMessage[] = [];

/** The older messages of the thread of `itemId`, `thread` as the account's items carry it, held and read where Instant surfaces is on in its workspace, `workspaceId`. */
export function useThreadOlder(
  itemId: string | undefined,
  workspaceId: string | undefined,
  thread: readonly InboxMessage[],
): ThreadOlder {
  const on = useWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES);
  const held = useHeld(inboxThreadOlderQuery(on ? workspaceId : undefined, itemId));
  const pages = "value" in held ? held.value : undefined;
  const [asked, setAsked] = useState<InboxOlderAsk | undefined>(undefined);
  // The ask out, read by a press in the same tick as another, before the state that holds it is drawn.
  const out = useRef<InboxOlderAsk | undefined>(undefined);
  const [seen, setSeen] = useState<Seen>({ itemId, thread, slides: undefined });
  let slides = seen.itemId === itemId ? seen.slides : undefined;

  // Note that the run sliding on is laid over the pages in the very draw that carries it, so none of them is drawn away for a frame before the host lays it, a first page still being read among them (`inboxThreadOlderOrReading`).
  if (seen.itemId !== itemId || seen.thread !== thread) {
    const reading =
      asked !== undefined && asked.itemId === itemId && asked.standing === INBOX_OLDER_ASK.READING
        ? asked.before
        : undefined;

    const base = inboxThreadOlderOrReading(inboxThreadOlderWithSlides(pages, slides), reading);

    const slide =
      seen.itemId === itemId ? inboxThreadSlideOf(base, seen.thread, thread) : undefined;

    slides = slide === undefined ? slides : inboxThreadSlidesWith(slides, slide);
    setSeen({ itemId, thread, slides });
  }

  // Note that the slide is drawn from `slides` while the host lays it, so nothing reads the mutation's own standing.
  const { mutate: slid } = useMutation(actMutation(ACT_KIND.AGENTS_INBOX_THREAD_OLDER_SLID));
  const from = pages?.top;

  // Note that the slides are told once the host holds pages below a top they slid from, a first page read as the run slid among them.
  useEffect(() => {
    const told = seen.slides;

    if (told === undefined || from === undefined || !told.froms.includes(from)) return;

    if (itemId === undefined || workspaceId === undefined || !on) return;
    slid({ workspaceId, itemId, from, top: told.top, messages: told.messages });
  }, [seen.slides, from, itemId, workspaceId, on, slid]);

  const drawn = inboxThreadOlderDrawn(inboxThreadOlderWithSlides(pages, slides), thread);
  const cursor = drawn.before;
  // Note that the host checks a continuation against the top it holds, never one a slide drawn here still lays over it.
  const continues = drawn.joined ? from : undefined;

  const ask = useCallback(
    (again: boolean) => {
      if (!on || itemId === undefined || workspaceId === undefined || cursor === undefined) return;

      if (inboxOlderAskHeldOff(out.current, itemId, cursor, again)) return;
      const asking: InboxOlderAsk = { itemId, before: cursor, standing: INBOX_OLDER_ASK.READING };
      out.current = asking;
      setAsked(asking);

      const settled = (standing: InboxOlderAskStanding) => {
        if (out.current !== asking) return;
        const next = { ...asking, standing };
        out.current = next;
        setAsked(next);
      };

      // Note that a page that landed is laid on the held pages by the host, which moves the cursor past the ask.
      const landed = (answer: AgentInboxThreadOlderAnswer) =>
        settled("failure" in answer ? INBOX_OLDER_ASK.FAILED : INBOX_OLDER_ASK.LANDED);

      askAct(ACT_KIND.AGENTS_INBOX_THREAD_OLDER, {
        itemId,
        before: cursor,
        workspaceId,
        ...(continues === undefined ? undefined : { continues }),
      }).then(landed, () => settled(INBOX_OLDER_ASK.FAILED));
    },
    [on, itemId, workspaceId, cursor, continues],
  );

  const load = useCallback(() => ask(false), [ask]);
  const retry = useCallback(() => ask(true), [ask]);

  const here =
    on && asked?.itemId === itemId && asked?.before === cursor && cursor !== undefined
      ? asked
      : undefined;

  return {
    messages: on ? drawn.messages : NONE,
    load: on && cursor !== undefined ? load : undefined,
    retry,
    loading: here?.standing === INBOX_OLDER_ASK.READING,
    failed: here?.standing === INBOX_OLDER_ASK.FAILED,
  };
}
