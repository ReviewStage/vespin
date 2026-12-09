import type { SandboxError } from "@repo/sandbox";
import { Effect } from "effect";

export const leftBehindAsCause = <A, R>(
  created: Effect.Effect<A, SandboxError, R>,
): Effect.Effect<A, SandboxError, R> =>
  Effect.catchTag(created, "SandboxLeftBehind", (left) =>
    Effect.andThen(
      Effect.logWarning(left.message).pipe(
        Effect.annotateLogs({ sandboxName: left.instanceId, provider: left.provider }),
      ),
      Effect.fail(left.cause),
    ),
  );
