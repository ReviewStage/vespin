import type { LiveReadInput } from "@repo/features/live-read";
import { LIVE_POLL_URL, LIVE_READ_HOLD } from "@repo/features/live-wire";
import type {
  PULL_REQUEST_CHAPTERS_READ,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "@repo/features/pull-request-chapters-live";
import { Clock, Effect } from "effect";
import { sameUser } from "./live-bound-read.js";
import { NO_ROWS_DIGEST, sealedAt } from "./poll-sealer.js";

export function* answerNoChapters({
  input,
  context,
}: {
  readonly input: LiveReadInput<
    typeof PULL_REQUEST_CHAPTERS_READ | typeof REPOSITORY_PULL_REQUEST_CHAPTERS_READ
  >;
  readonly context: { readonly userId: string };
}) {
  yield* sameUser(input, context.userId);

  if (input.after === NO_ROWS_DIGEST) yield* Effect.sleep(LIVE_READ_HOLD);
  const now = yield* Clock.currentTimeMillis;

  return {
    url: LIVE_POLL_URL,
    queries: { chapters: sealedAt(now, { rows: [], digest: NO_ROWS_DIGEST }) },
    generatable: false,
  };
}
