import { expect, it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { noNetwork } from "@repo/wire/testing";
import { Effect, Layer, Logger, Redacted } from "effect";
import { HostedEnvironment } from "../environment.js";
import { VOICE_CALLER_ENVIRONMENT } from "../testing/voice-callers.js";
import { refreshStalePlanUsage } from "./plan-usage-refresh.js";

const UNREADABLE_RING = "1:not-a-32-byte-key";

it.layer(getTestDB())("a plan usage refresh", (it) => {
  it.effect("names the key ring it cannot read, never its value", () => {
    const logged: string[] = [];

    return Effect.gen(function* () {
      expect(yield* refreshStalePlanUsage("user-fixture", [])).toBe(false);
      expect(logged).toEqual([expect.stringContaining("PROVIDER_KEY_ENCRYPTION_KEYS")]);
      expect(logged.join()).not.toContain("not-a-32-byte-key");
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          noNetwork,
          Layer.succeed(HostedEnvironment, {
            ...VOICE_CALLER_ENVIRONMENT,
            providerKeyEncryptionKeys: Redacted.make(UNREADABLE_RING),
          }),
          Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
        ),
      ),
    );
  });
});
