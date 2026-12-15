import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { type CarriedDraft, carryDraft, type DraftEnd } from "@repo/features/inbox-draft";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { composerDraftSync } from "../composer-draft-sync.js";
import { useInboxRowsSource } from "../host/host-provider.js";
import { dropSentThreadDraft, threadDraftEnd } from "../inbox/use-thread-answer.js";
import { heldPictureOf } from "../use-attached-pictures.js";
import {
  clearSentAgentDraft,
  keepDraft,
  keepPictures,
  keptDraft,
  keptPictures,
} from "./composer-drafts.js";
import { useFollowedAgent } from "./use-agent.js";

export const THREAD_BOX = {
  CHAT: "chat",
  INBOX: "inbox",
} as const;

export type ThreadBoxStands =
  | { readonly box: typeof THREAD_BOX.CHAT }
  | { readonly box: typeof THREAD_BOX.INBOX; readonly itemId: string };

const lastStood = new Map<string, Map<string, ThreadBoxStands>>();

function keptReplyEnd(
  agentId: string,
  root: string,
  taskId: string | null,
  workspaceId: string | undefined,
): DraftEnd {
  const place = {
    kind: COMPOSER_DRAFT_PLACE.AGENT,
    taskId,
    agentId,
    thread: root,
  } as const;

  const room = () =>
    (keptDraft(agentId, root)?.words ?? "") === "" && keptPictures(agentId, root).length === 0;

  const take = (): CarriedDraft | undefined => {
    if (room()) return undefined;
    const words = keptDraft(agentId, root)?.words ?? "";
    const pictures = keptPictures(agentId, root);
    clearSentAgentDraft(agentId, root);

    if (workspaceId !== undefined) composerDraftSync.clearAgentDraftOnSend(workspaceId, place);

    return { words, files: pictures.map((picture) => picture.file) };
  };

  const lay = (draft: CarriedDraft) => {
    keepDraft(agentId, root, { words: draft.words, laidFor: undefined });
    keepPictures(agentId, root, draft.files.map(heldPictureOf));

    if (workspaceId !== undefined)
      composerDraftSync.noteAgentDraft(workspaceId, place, draft.words, draft.files);
  };

  return { room, take, lay };
}

function sameStand(one: ThreadBoxStands | undefined, other: ThreadBoxStands): boolean {
  return (
    one?.box === other.box &&
    (one.box === THREAD_BOX.CHAT || (other.box === THREAD_BOX.INBOX && one.itemId === other.itemId))
  );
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
  const rows = useInboxRowsSource();
  const agent = useFollowedAgent(agentId);
  const workspaceId = agent?.workspaceId;
  const taskId = agent?.taskId ?? null;

  const inboxEndOf = (targetItemId: string): DraftEnd => {
    const row = rows.row(targetItemId);

    return threadDraftEnd(
      targetItemId,
      {
        kind: COMPOSER_DRAFT_PLACE.INBOX,
        taskId: row?.taskId ?? taskId,
        agentId: row?.agentId ?? agentId,
        itemId: targetItemId,
      },
      workspaceId,
      row?.revision,
    );
  };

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

    const left = last.box === THREAD_BOX.INBOX ? rows.row(last.itemId) : undefined;

    if (left !== undefined) dropSentThreadDraft(left, workspaceId);

    if (last.box === THREAD_BOX.INBOX && stands.box === THREAD_BOX.INBOX) return;
    const chatEnd = chat ?? keptReplyEnd(agentId, root, taskId, workspaceId);
    const from = last.box === THREAD_BOX.CHAT ? chatEnd : inboxEndOf(last.itemId);
    const to = stands.box === THREAD_BOX.CHAT ? chatEnd : inboxEndOf(stands.itemId);

    carryDraft(from, to);
  });

  useLayoutEffect(() => carry(), [agentId, root, box, itemId]);
}
