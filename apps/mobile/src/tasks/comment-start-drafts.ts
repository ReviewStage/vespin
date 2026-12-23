import type { AgentAttachment } from "@repo/features/agent-wire";
import type { DescriptionBlock } from "@repo/features/description-blocks";
import { DESCRIPTION_COMMENT_SCOPE } from "@repo/features/description-comment-wire";
import type { HeldPicture } from "../use-attached-pictures.js";
import { putsBack } from "./comment-refusals.js";

export type StartSpan = Pick<DescriptionBlock, "from" | "to" | "quote"> & {
  readonly scope?: typeof DESCRIPTION_COMMENT_SCOPE.WORDS;
};

export interface SentStart {
  readonly words: string;
  readonly files: readonly AgentAttachment[];
  readonly key: string;
  readonly threadId: string;
}

export interface StartDraft {
  readonly quote: string | undefined;
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
  readonly sent: SentStart | undefined;
  readonly note?: string | undefined;
}

type StartScope = typeof DESCRIPTION_COMMENT_SCOPE.BLOCK | typeof DESCRIPTION_COMMENT_SCOPE.WORDS;

type ScopeDrafts = Map<number, Map<number, StartDraft>>;

const startDrafts = new Map<string, Map<StartScope, ScopeDrafts>>();

export function scopeOf(block: StartSpan): StartScope {
  return block.scope ?? DESCRIPTION_COMMENT_SCOPE.BLOCK;
}

let startDraftsForgotten = 0;

export function startDraftGeneration(): number {
  return startDraftsForgotten;
}

export function forgetStartDrafts(): void {
  startDrafts.clear();
  startDraftsForgotten += 1;
}

function heldDraftAt(taskId: string, block: StartSpan | undefined): StartDraft | undefined {
  if (block === undefined) return undefined;

  return startDrafts.get(taskId)?.get(scopeOf(block))?.get(block.from)?.get(block.to);
}

export function startDraftOf(taskId: string, block: StartSpan | undefined): StartDraft | undefined {
  const draft = heldDraftAt(taskId, block);

  return draft?.quote === block?.quote ? draft : undefined;
}

export function keepStartDraft(
  taskId: string,
  block: StartSpan,
  draft: StartDraft | undefined,
): void {
  const scopes = startDrafts.get(taskId) ?? new Map<StartScope, ScopeDrafts>();
  const spans = scopes.get(scopeOf(block)) ?? new Map<number, Map<number, StartDraft>>();
  const ends = spans.get(block.from) ?? new Map<number, StartDraft>();

  if (draft === undefined) ends.delete(block.to);
  else ends.set(block.to, draft);

  if (ends.size === 0) spans.delete(block.from);
  else spans.set(block.from, ends);

  if (spans.size === 0) scopes.delete(scopeOf(block));
  else scopes.set(scopeOf(block), spans);

  if (scopes.size === 0) startDrafts.delete(taskId);
  else startDrafts.set(taskId, scopes);
}

export function putBackStartDraft(
  taskId: string,
  block: StartSpan,
  forgotten: number,
  draft: StartDraft,
): boolean {
  if (forgotten !== startDraftsForgotten) return false;
  const now = heldDraftAt(taskId, block);
  const ours = now === undefined || (now.quote === draft.quote && putsBack(now));

  if (!ours) return false;
  keepStartDraft(taskId, block, draft);

  return true;
}
