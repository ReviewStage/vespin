/**
 * cloud-browser-review.ts -- a member's review of a cloud Browser tab's page: notes on elements they picked, held in this window unsent until Send review sends them to the agent together, as a page's review is held and finished (`page-review.tsx`).
 *
 * A note is a pending comment like a page's held one, so the same pin,
 * card, edit, Undo'd delete, and Review press draw it: its element's role
 * and name are its quote line, and its element's crop is its first file,
 * which the member may take off or add to as a comment's files. Each holds
 * the element picked and the page it stood on, which the message tells the
 * agent (`@repo/features/browser-notes`), and the count of the page's moves
 * when it was picked, which its pin stands only while it still matches
 * (`cloud-browser-pane.tsx`). The notes are held for the account signed in,
 * in this window alone (`heldLines`), as a send not sent is: never in
 * storage, since a crop is the page's pixels, and gone with a reload.
 *
 * Sending the review sends every note on the tab as one message from the
 * member, its summary first where one is written, through the one send a
 * note's own Comment takes, so the agent hears it once and the transcript
 * draws it as the member's comment (`browserNotesMessage`); the notes it
 * carried are let go once it lands, and stay held where it does not.
 */

import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  type BrowserNote,
  type BrowserNoteElement,
  type BrowserNotePage,
  type BrowserNotesMessage,
  browserNoteElement,
  browserNotesMessage,
  notesFit,
} from "@repo/features/browser-notes";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useSelector } from "@tanstack/react-store";
import { useMemo, useState } from "react";
import { heldLines } from "../composer-drafts.js";
import {
  editHeld,
  type PendingComment,
  type ReviewControl,
  removeHeld,
  useHeldEdits,
} from "./page-review.js";

/** One note held in a member's review of a Browser tab, unsent. */
export interface HeldBrowserNote extends PendingComment {
  readonly agentId: string;
  readonly tabId: string;
  readonly picked: BrowserNoteElement;
  /** The page the element stood on when picked, which the tab may have moved on from since. */
  readonly page: BrowserNotePage;
  /** How many times the page had moved under the member when the note was picked, which its pin stands only while it still matches. */
  readonly moves: number;
}

/** A note being held: its words and files, and what it is on. */
export type BrowserNoteHeld = Pick<
  HeldBrowserNote,
  "words" | "attachments" | "picked" | "page" | "moves"
>;

/** A Browser tab's review as its pane draws and presses it. */
export interface BrowserReviewControl extends ReviewControl<HeldBrowserNote> {
  /** Holds a note in the review, starting it where none was held; answers false where it would not fit the one message the review is sent as. */
  readonly hold: (note: BrowserNoteHeld) => boolean;
  /**
   * Sends one note at once, alone, under the key its field keeps while it is
   * sent again, as a comment's Comment does; answers whether it landed. A
   * send under a key that went before goes on the element and page it first
   * went on, so a Retry after another pick never sends its words on that one.
   */
  readonly sendNow: (note: BrowserNoteHeld, clientKey: string) => Promise<boolean>;
}

/** Every note held, the account signed in's alone, in the order they were held. */
const notes = heldLines<HeldBrowserNote>();

/** What each note sent at once and not yet landed was on, by the key its field sends it under, so a Retry sends it on that again. */
const sentOn = new Map<
  string,
  Pick<BrowserNoteHeld, "picked" | "page" | "moves" | "attachments">
>();

/** The last move counted, across every pane, so no two moves anywhere share a count. */
let lastMove = 0;

/** A count no move before it took: the page moved under the member, or the pane drew it at another size. */
export function nextPageMove(): number {
  lastMove += 1;

  return lastMove;
}

/** A note as the message tells it. */
function noteOf(
  note: Pick<HeldBrowserNote, "words" | "picked" | "page">,
  files: readonly AgentAttachment[],
): BrowserNote {
  return { words: note.words, element: note.picked, page: note.page, attachments: files };
}

/** A note as its review holds it, under a key of its own, its element its quote line. */
function heldOf(agentId: string, tabId: string, note: BrowserNoteHeld): HeldBrowserNote {
  const clientKey = crypto.randomUUID();

  return {
    ...note,
    agentId,
    tabId,
    clientKey,
    element: { path: clientKey, quote: browserNoteElement(note.picked), section: "" },
  };
}

/** The review of one Browser tab, held in this window; `send` sends the message it makes under its key, answering whether it landed. */
export function useBrowserReview(
  agentId: string,
  tabId: string,
  send: (message: BrowserNotesMessage, clientKey: string) => Promise<boolean>,
): BrowserReviewControl {
  const all = useSelector(notes.store);
  const sends = useAsyncAction<true>(() => true);
  const { editing, markEditing } = useHeldEdits();
  // The summary of a send that did not land, which Retry sends again, since the panel lets its words go as they are sent.
  const [summaryLeft, setSummaryLeft] = useState("");

  const held = useMemo(
    () => all.filter((note) => note.agentId === agentId && note.tabId === tabId),
    [all, agentId, tabId],
  );

  const asNotes = (some: readonly HeldBrowserNote[]) =>
    some.map((note) => noteOf(note, note.attachments));

  return {
    held,
    landed: false,
    sending: sends.running,
    failed: sends.refusal === true,
    hold: (note) => {
      const next = heldOf(agentId, tabId, note);

      if (!notesFit(asNotes([...held, next]))) return false;
      notes.set((now) => [...now, next]);

      return true;
    },
    sendNow: async (note, clientKey) => {
      const was = sentOn.get(clientKey);

      // Note that a note sent again keeps the crop it first went with, before the files its words carry now.
      const on =
        was === undefined
          ? note
          : {
              ...note,
              ...was,
              attachments: [...was.attachments.slice(0, 1), ...note.attachments.slice(1)],
            };

      sentOn.set(clientKey, on);
      const landed = await send(browserNotesMessage([noteOf(on, on.attachments)]), clientKey);

      if (landed) sentOn.delete(clientKey);

      return landed;
    },
    edit: (clientKey, words, attachments) => editHeld(notes, clientKey, words, attachments),
    remove: (clientKey) => removeHeld(notes, clientKey),
    discard: () => {
      sends.clear();
      setSummaryLeft("");
      notes.set((now) => now.filter((note) => !held.includes(note)));
    },
    send: async (written) => {
      const [first] = held;
      const summary = written.trim() === "" ? summaryLeft : written;

      // Note that an edit standing open would change words after they went, so it is saved or canceled first.
      if (editing || first === undefined) return false;
      const going = new Set(held.map((note) => note.clientKey));

      // Note that the review goes under its first note's key, so a send whose answer was lost and is sent again reaches the agent once; a summary that would not fit beside the notes is refused, never cut.
      return sends.run(async () => {
        setSummaryLeft(summary);

        if (!notesFit(asNotes(held), summary)) return true;

        if (!(await send(browserNotesMessage(asNotes(held), summary), first.clientKey))) {
          return true;
        }

        setSummaryLeft("");
        notes.set((now) => now.filter((note) => !going.has(note.clientKey)));

        return undefined;
      });
    },
    editing,
    markEditing,
  };
}
