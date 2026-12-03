import type { AgentAttachment } from "@repo/features/agent-wire";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useSelector } from "@tanstack/react-store";
import { useMemo, useState } from "react";
import { heldLines } from "../composer-drafts.js";
import {
  type BrowserNote,
  type BrowserNoteElement,
  type BrowserNotePage,
  type BrowserNotesMessage,
  browserNoteElement,
  browserNotesMessage,
  notesFit,
} from "./browser-notes.js";
import {
  editHeld,
  type PendingComment,
  type ReviewControl,
  removeHeld,
  useHeldEdits,
} from "./page-review.js";

export interface HeldBrowserNote extends PendingComment {
  readonly agentId: string;
  readonly tabId: string;
  readonly picked: BrowserNoteElement;
  readonly page: BrowserNotePage;
  readonly moves: number;
}

export type BrowserNoteHeld = Pick<
  HeldBrowserNote,
  "words" | "attachments" | "picked" | "page" | "moves"
>;

export interface BrowserReviewControl extends ReviewControl<HeldBrowserNote> {
  readonly hold: (note: BrowserNoteHeld) => boolean;
  readonly sendNow: (note: BrowserNoteHeld, clientKey: string) => Promise<boolean>;
}

const notes = heldLines<HeldBrowserNote>();

const sentOn = new Map<
  string,
  Pick<BrowserNoteHeld, "picked" | "page" | "moves" | "attachments">
>();

let lastMove = 0;

export function nextPageMove(): number {
  lastMove += 1;

  return lastMove;
}

function noteOf(
  note: Pick<HeldBrowserNote, "words" | "picked" | "page">,
  files: readonly AgentAttachment[],
): BrowserNote {
  return { words: note.words, element: note.picked, page: note.page, attachments: files };
}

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

export function useBrowserReview(
  agentId: string,
  tabId: string,
  send: (message: BrowserNotesMessage, clientKey: string) => Promise<boolean>,
): BrowserReviewControl {
  const all = useSelector(notes.store);
  const sends = useAsyncAction<true>(() => true);
  const { editing, markEditing } = useHeldEdits();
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

      if (editing || first === undefined) return false;
      const going = new Set(held.map((note) => note.clientKey));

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
