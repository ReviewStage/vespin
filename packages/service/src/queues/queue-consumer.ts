import type { Database } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import type { WireValue } from "@repo/wire";
import { handleCallback } from "@vercel/queue";
import { Cause, type Context, Data, Duration, Effect, Exit } from "effect";

export const QUEUE_ACKNOWLEDGED = { acknowledged: true } as const;

export type QueueAnswer =
  | typeof QUEUE_ACKNOWLEDGED
  | { readonly acknowledged: false; readonly again: Duration.Duration };

class DeliveredAgain extends Data.TaggedError("DeliveredAgain")<{
  readonly afterSeconds: number;
}> {}

function secondsOf(wait: Duration.Duration): number {
  return Math.max(1, Math.ceil(Duration.toSeconds(wait)));
}

export function queueConsumer<R>(
  services: Context.Context<R | Database>,
  job: string,
  consume: (
    message: WireValue,
    deliveryCount: number,
  ) => Effect.Effect<QueueAnswer, unknown, R | Database>,
  failedAgain?: Duration.Duration,
): (request: Request) => Promise<Response> {
  return handleCallback<WireValue>(
    async (message, metadata) => {
      const exit = await Effect.runPromiseExitWith(services)(
        consume(message, metadata.deliveryCount).pipe(
          Effect.withErrorReporting({ defectsOnly: true }),
          runAsSystem(job),
        ),
      );

      if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);

      if (!exit.value.acknowledged) {
        throw new DeliveredAgain({ afterSeconds: secondsOf(exit.value.again) });
      }
    },
    {
      retry: (error) => {
        if (error instanceof DeliveredAgain) return { afterSeconds: error.afterSeconds };

        return failedAgain === undefined ? undefined : { afterSeconds: secondsOf(failedAgain) };
      },
    },
  );
}
