import { type InboxRow, inboxItemOfRow } from "@repo/features/inbox-digest";
import { type CarriedDraft, carryDraft, type DraftEnd } from "@repo/features/inbox-draft";
import { chatBoxCarriesFrom } from "@repo/features/manager-chat-ask";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { threadDraftEnd } from "../inbox/use-thread-answer.js";
import { heldPictureOf } from "../use-attached-pictures.js";
import { keepDraft, keepPictures, keptDraft, keptPictures } from "./composer-drafts.js";
import { useManagerAskRows } from "./use-chat-thread-ask.js";

export const THREAD_BOX = {
  CHAT: "chat",
  INBOX: "inbox",
} as const;

export type ThreadBoxStands =
  | { readonly box: typeof THREAD_BOX.CHAT }
  | { readonly box: typeof THREAD_BOX.INBOX; readonly itemId: string };

const lastStood = new Map<string, Map<string, ThreadBoxStands>>();

function keptReplyEnd(agentId: string, root: string): DraftEnd {
  const room = () =>
    (keptDraft(agentId, root)?.words ?? "") === "" && keptPictures(agentId, root).length === 0;

  const take = (): CarriedDraft | undefined => {
    if (room()) return undefined;
    const words = keptDraft(agentId, root)?.words ?? "";
    const pictures = keptPictures(agentId, root);
    keepDraft(agentId, root, undefined);
    keepPictures(agentId, root, []);

    return { words, files: pictures.map((picture) => picture.file) };
  };

  const lay = (draft: CarriedDraft) => {
    keepDraft(agentId, root, { words: draft.words, laidFor: undefined });
    keepPictures(agentId, root, draft.files.map(heldPictureOf));
  };

  return { room, take, lay };
}

function sameStand(one: ThreadBoxStands | undefined, other: ThreadBoxStands): boolean {
  return (
    one?.box === other.box &&
    (one.box === THREAD_BOX.CHAT || (other.box === THREAD_BOX.INBOX && one.itemId === other.itemId))
  );
}

function carriesFrom(asks: ReadonlyMap<string, InboxRow>, itemId: string): boolean {
  const left = [...asks.values()].find((row) => row.id === itemId);

  return left === undefined || chatBoxCarriesFrom(inboxItemOfRow(left));
}

export function useThreadBoxCarry(
  agentId: string,
  root: string,
  stands: ThreadBoxStands | undefined,
  chat: DraftEnd | undefined,
  drawnBefore?: ThreadBoxStands,
): void {
  const box = stands?.box;
  const itemId = stands?.box === THREAD_BOX.INBOX ? stands.itemId : undefined;
  const unknown = useRef(false);
  const asks = useManagerAskRows(agentId);

  const carry = useEffectEvent(() => {
    if (stands === undefined) {
      unknown.current = true;

      return;
    }

    const threads = lastStood.get(agentId) ?? new Map<string, ThreadBoxStands>();
    const drewBefore = unknown.current ? drawnBefore : undefined;
    unknown.current = false;

    const last =
      drewBefore !== undefined && stands.box === THREAD_BOX.INBOX
        ? drewBefore
        : (threads.get(root) ?? drawnBefore);

    lastStood.set(agentId, threads.set(root, stands));

    if (last === undefined || sameStand(last, stands)) return;

    if (last.box === THREAD_BOX.INBOX && !carriesFrom(asks, last.itemId)) {
      threadDraftEnd(last.itemId).take();

      return;
    }

    if (last.box === THREAD_BOX.INBOX && stands.box === THREAD_BOX.INBOX) return;
    const chatEnd = chat ?? keptReplyEnd(agentId, root);
    const from = last.box === THREAD_BOX.CHAT ? chatEnd : threadDraftEnd(last.itemId);
    const to = stands.box === THREAD_BOX.CHAT ? chatEnd : threadDraftEnd(stands.itemId);

    carryDraft(from, to);
  });

  useLayoutEffect(() => carry(), [agentId, root, box, itemId]);
}
