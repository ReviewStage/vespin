// thread-box-carry.ts -- what the reader typed in a Manager chat thread's box carried into the Inbox's box as it takes the box's place while an ask waits on the reader, and back once it no longer does, wherever the thread's box stands: its own page or a feed card's foot.

import { type CarriedDraft, carryDraft, type DraftEnd } from "@repo/features/inbox-draft";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { threadDraftEnd } from "../inbox/use-thread-answer.js";
import { heldPictureOf } from "../use-attached-pictures.js";
import { keepDraft, keepThreadPictures, keptDraft, keptThreadPictures } from "./composer-drafts.js";

/** Which of a thread's two boxes stands: the chat's own, or the Inbox's over the ask that waits on the reader. */
export const THREAD_BOX = {
  CHAT: "chat",
  INBOX: "inbox",
} as const;

/** The box standing at a thread's foot, and the ask's Inbox thread where it is the Inbox's. */
export type ThreadBoxStands =
  | { readonly box: typeof THREAD_BOX.CHAT }
  | { readonly box: typeof THREAD_BOX.INBOX; readonly itemId: string };

/** The box that last stood for each thread, by the Manager and then the thread's root, so a box that takes its place, here or on another screen, knows what to carry from. */
const lastStood = new Map<string, Map<string, ThreadBoxStands>>();

/** The words and pictures kept for a thread's chat box while no composer holds them, as its card's box keeps them between draws. */
function keptReplyEnd(agentId: string, root: string): DraftEnd {
  const room = () =>
    (keptDraft(agentId, root)?.words ?? "") === "" &&
    keptThreadPictures(agentId, root).length === 0;

  const take = (): CarriedDraft | undefined => {
    if (room()) return undefined;
    const words = keptDraft(agentId, root)?.words ?? "";
    const pictures = keptThreadPictures(agentId, root);
    keepDraft(agentId, root, undefined);
    keepThreadPictures(agentId, root, []);

    return { words, files: pictures.map((picture) => picture.file) };
  };

  const lay = (draft: CarriedDraft) => {
    keepDraft(agentId, root, { words: draft.words, laidFor: undefined });
    keepThreadPictures(agentId, root, draft.files.map(heldPictureOf));
  };

  return { room, take, lay };
}

/** Whether two boxes are the same box over the same thread. */
function sameStand(one: ThreadBoxStands | undefined, other: ThreadBoxStands): boolean {
  return (
    one?.box === other.box &&
    (one.box === THREAD_BOX.CHAT || (other.box === THREAD_BOX.INBOX && one.itemId === other.itemId))
  );
}

/**
 * Carries what the reader typed in the box that last stood for the thread
 * `root` of the Manager `agentId`'s chat into the box `stands` names as it
 * takes its place, and records it as the box standing, before the box is
 * drawn on screen. `chat` is the chat composer's own words and pictures
 * where one holds them live (the thread's page, or a card's chat box), so
 * they move in and out of the field itself; elsewhere the chat's are read
 * where its box keeps them. Note that nothing typed is dropped or written
 * over: words find their way into a box only while it holds none
 * (`carryDraft`), and stay where they were otherwise; and that one ask's
 * box taking another ask's place carries nothing, each keeping its own.
 * `drawnBefore` is the box a screen drew while it recorded none (`stands`
 * none), as a thread's page draws the chat's while its ask is read, which
 * the box it then records carries from, as it does where no screen recorded
 * one before.
 */
export function useThreadBoxCarry(
  agentId: string,
  root: string,
  stands: ThreadBoxStands | undefined,
  chat: DraftEnd | undefined,
  drawnBefore?: ThreadBoxStands,
): void {
  const box = stands?.box;
  const itemId = stands?.box === THREAD_BOX.INBOX ? stands.itemId : undefined;
  // Whether the screen drew `drawnBefore` while it recorded no box, since it last recorded one.
  const unknown = useRef(false);

  const carry = useEffectEvent(() => {
    if (stands === undefined) {
      unknown.current = true;

      return;
    }

    const threads = lastStood.get(agentId) ?? new Map<string, ThreadBoxStands>();
    // Note that an ask's box taking the place of the box that stood while none was recorded carries from that one, so what was typed in it goes into the ask's box even where that box is the one recorded before it; the chat's own box taking its place carries from the box recorded before, so a note left in an ask that no longer waits comes back into the chat's.
    const drewBefore = unknown.current ? drawnBefore : undefined;
    unknown.current = false;

    const last =
      drewBefore !== undefined && stands.box === THREAD_BOX.INBOX
        ? drewBefore
        : (threads.get(root) ?? drawnBefore);

    lastStood.set(agentId, threads.set(root, stands));

    // Note that a box that takes the place of another ask's Inbox box carries nothing over, since each ask's draft is its own Inbox thread's, which its own box takes back up when it stands again.
    if (last === undefined || sameStand(last, stands)) return;

    if (last.box === THREAD_BOX.INBOX && stands.box === THREAD_BOX.INBOX) return;
    const chatEnd = chat ?? keptReplyEnd(agentId, root);
    const from = last.box === THREAD_BOX.CHAT ? chatEnd : threadDraftEnd(last.itemId);
    const to = stands.box === THREAD_BOX.CHAT ? chatEnd : threadDraftEnd(stands.itemId);

    carryDraft(from, to);
  });

  // Note that the carry runs only as the box standing changes, never as the chat's words do.
  useLayoutEffect(() => carry(), [agentId, root, box, itemId]);
}
