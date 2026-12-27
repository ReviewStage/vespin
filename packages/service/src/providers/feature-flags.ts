import type { FeatureFlag } from "@repo/features/feature-flags";
import { waitUntil } from "@vercel/functions";
import { Effect, Redacted } from "effect";
import { PostHog } from "posthog-node";
import { HostedEnvironment } from "../environment.js";
import { WORKSPACE_GROUP_TYPE } from "../events/events.js";

export const featureEnabled = Effect.fnUntraced(function* (
  flag: FeatureFlag,
  userId: string,
  workspaceId?: string,
) {
  const { posthogProjectApiKey: key, posthogIngestHost: host } = yield* HostedEnvironment;

  if (key === undefined) return false;

  const posthog = new PostHog(Redacted.value(key), {
    ...(host === undefined ? undefined : { host }),
    flushAt: 1,
    flushInterval: 0,
  });

  const flags = yield* Effect.promise(() =>
    posthog.evaluateFlags(userId, {
      flagKeys: [flag],
      ...(workspaceId === undefined
        ? undefined
        : { groups: { [WORKSPACE_GROUP_TYPE]: workspaceId } }),
    }),
  );

  const enabled = flags.isEnabled(flag);

  waitUntil(posthog.shutdown());

  return enabled;
});
