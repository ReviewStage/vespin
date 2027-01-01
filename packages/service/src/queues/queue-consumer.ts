import type { Database } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import type { WireValue } from "@repo/wire";
import { handleCallback } from "@vercel/queue";
import { Cause, type Context, Data, Duration, Effect, Exit } from "effect";
import {
  deliveryMeasured,
  QUEUE_DROP,
  type QueueDrop,
  type QueueName,
  queueDropCounted,
} from "./queue-delivery.js";

export const QUEUE_ACKNOWLEDGED = { acknowledged: true } as const;

export const QUEUE_UNDECODABLE = {
  acknowledged: true,
  dropped: QUEUE_DROP.UNDECODABLE,
} as const;

export type QueueAnswer =
  | { readonly acknowledged: true; readonly dropped?: QueueDrop }
  | { readonly acknowledged: false; readonly again: Duration.Duration };

export type FailedAgain = Duration.Duration | ((deliveryCount: number) => Duration.Duration);

export function failedAgainAfter(again: FailedAgain, deliveryCount: number): Duration.Duration {
  return Duration.isDuration(again) ? again : again(deliveryCount);
}

class DeliveredAgain extends Data.TaggedError("DeliveredAgain")<{
  readonly afterSeconds: number;
}> {}

function secondsOf(wait: Duration.Duration): number {
  return Math.max(1, Math.ceil(Duration.toSeconds(wait)));
}

export function queueConsumer<R>(
  services: Context.Context<R | Database>,
  queue: QueueName,
  consume: (
    message: WireValue,
    deliveryCount: number,
  ) => Effect.Effect<QueueAnswer, unknown, R | Database>,
  failedAgain?: FailedAgain,
): (request: Request) => Promise<Response> {
  return handleCallback<WireValue>(
    async (message, metadata) => {
      const exit = await Effect.runPromiseExitWith(services)(
        deliveryMeasured(
          queue,
          metadata.deliveryCount,
          consume(message, metadata.deliveryCount).pipe(
            Effect.withErrorReporting({ defectsOnly: true }),
            Effect.tap((answer) =>
              answer.acknowledged && answer.dropped !== undefined
                ? queueDropCounted(queue, answer.dropped)
                : Effect.void,
            ),
          ),
        ).pipe(runAsSystem(queue)),
      );

      if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);

      if (!exit.value.acknowledged) {
        throw new DeliveredAgain({ afterSeconds: secondsOf(exit.value.again) });
      }
    },
    {
      retry: (error, { deliveryCount }) => {
        if (error instanceof DeliveredAgain) return { afterSeconds: error.afterSeconds };

        return failedAgain === undefined
          ? undefined
          : { afterSeconds: secondsOf(failedAgainAfter(failedAgain, deliveryCount)) };
      },
    },
  );
}
