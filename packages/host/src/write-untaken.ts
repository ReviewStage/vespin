import { WRITE_UNTAKEN, type WriteUntaken } from "@repo/features/keyed-write";
import type { Refused, Written } from "@repo/sync";
import { hostMintedId } from "@repo/wire/host-ids";

export interface WriteAnswers<Answer> {
  readonly kept: Answer;
  readonly refused: Answer;
}

export function untaken<Change, Answer>(
  failure: WriteUntaken,
  answers: WriteAnswers<Answer>,
): Written<Change, Answer> | Refused<Answer, Change> {
  return failure === WRITE_UNTAKEN.ALREADY_WRITTEN
    ? { answer: answers.kept, txid: undefined, settled: true }
    : { refused: answers.refused };
}

export function callKey(key: string | undefined, call: number): string | undefined {
  return key === undefined ? undefined : hostMintedId([key, String(call)]);
}
