import { Sandbox } from "@insforge/instabox-sdk";
import { Data, Duration, Effect, Layer } from "effect";
import { errorWords, REFUSAL, sandboxRefusal } from "../refusal.js";
import { redactedDetail } from "../scrubbed-output.js";
import { SANDBOX_CALL, SandboxUnavailable } from "../vocabulary.js";
import { InstaboxUsage, type InstaboxUsageService } from "./usage.js";

const READ_WAIT = Duration.seconds(10);

class UsageUnread extends Data.TaggedError("UsageUnread")<{
  readonly gone: boolean;
  readonly detail: string;
}> {}

const usedIn: InstaboxUsageService["usedIn"] = (sandboxName, { from, to }) =>
  Effect.tryPromise({
    try: () =>
      Sandbox.getUsage(sandboxName, {
        from,
        to,
        requestTimeoutMs: Duration.toMillis(READ_WAIT),
      }),
    catch: (cause) =>
      new UsageUnread({
        gone: sandboxRefusal(cause).code === REFUSAL.GONE,
        detail: redactedDetail(errorWords(cause)),
      }),
  }).pipe(
    Effect.withSpan("web/instaboxUsage"),
    Effect.map((usage) => ({
      runningSeconds: usage.runningSeconds,
      vcpuSeconds: usage.vcpuSeconds,
      memGibSeconds: usage.memGiBSeconds,
      diskGibSeconds: usage.diskGiBSeconds,
      egressBytes: usage.egressBytes,
    })),
    Effect.catchIf(
      (unread) => unread.gone,
      () => Effect.succeed(undefined),
    ),
    Effect.mapError(
      (unread) => new SandboxUnavailable({ call: SANDBOX_CALL.GET, detail: unread.detail }),
    ),
  );

export const instaboxUsageLayer: Layer.Layer<InstaboxUsage> = Layer.succeed(InstaboxUsage, {
  usedIn,
});
