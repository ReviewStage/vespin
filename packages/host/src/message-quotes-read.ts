import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { refusedFacts } from "@repo/features/failure-facts";
import type { LiveReadAnswer } from "@repo/features/live-read";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { MESSAGE_QUOTES_READ, type MessageQuotesHolder } from "@repo/features/message-quotes-live";
import { Effect, Option, Schema } from "effect";
import type { HeldAnswers } from "./live-collection.js";
import { accountSeal, pushLive } from "./live-push.js";
import type { PoolRow } from "./pool-rows.js";

export type PooledMessageQuotes = MessageQuotesHolder & { readonly id: string };

const readHolders = Schema.decodeUnknownOption(MESSAGE_QUOTES_READ.rows.fields.holders);

interface QuotesUnanswered {
  readonly failure: string;
}

export interface MessageQuotesDependencies {
  readonly seal: (
    holder: LinkedMessageKey,
    poll: boolean,
    userId: string,
    after: string | undefined,
    sync: string,
  ) => Effect.Effect<LiveReadAnswer<typeof MESSAGE_QUOTES_READ> | QuotesUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
}

function pooledOf(holder: MessageQuotesHolder): PooledMessageQuotes {
  return { ...holder, id: holder.holderMessageId };
}

function holdersAfter(
  held: readonly MessageQuotesHolder[],
  moved: readonly MessageQuotesHolder[],
  gone: readonly string[],
): readonly MessageQuotesHolder[] {
  const replaced = new Set([...gone, ...moved.map((row) => row.holderMessageId)]);

  return [...held.filter((row) => !replaced.has(row.holderMessageId)), ...moved];
}

export function followMessageQuotes(
  dependencies: MessageQuotesDependencies,
  holder: LinkedMessageKey,
  answers: HeldAnswers<readonly PoolRow[]>,
): Effect.Effect<void> {
  let denied = false;
  let held: readonly MessageQuotesHolder[] = [];

  return pushLive({
    seal: accountSeal(dependencies, (userId, poll, after, sync) =>
      Effect.map(dependencies.seal(holder, poll, userId, after, sync ?? ""), (sealed) => {
        denied = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

        return sealed;
      }),
    ),
    rows: MESSAGE_QUOTES_READ.rows,
    decode: (parts, moved) =>
      Option.map(readHolders(parts.holders), (rows) => {
        held = moved === undefined ? rows : holdersAfter(held, rows, moved.gone);

        return held;
      }),
    publish: (read, cause) =>
      Effect.sync(() => {
        if (read === undefined) {
          return denied
            ? answers.refused(refusedFacts(AGENT_CALL_FAILURE.NOT_FOUND, cause))
            : answers.unanswered(cause);
        }

        answers.answered(read.map(pooledOf));
      }),
  });
}
