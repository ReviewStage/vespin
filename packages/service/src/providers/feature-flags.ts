import type { FeatureFlag } from "@repo/features/feature-flags";
import { waitUntil } from "@vercel/functions";
import { Config, Effect, Redacted } from "effect";
import { PostHog } from "posthog-node";
import { plain, secret } from "../environment.js";
import { WORKSPACE_GROUP_TYPE } from "../events/events.js";
import { POSTHOG_ENVIRONMENT } from "./posthog.js";

const projectConfig = Config.all({
  key: secret(POSTHOG_ENVIRONMENT.PROJECT_API_KEY),
  host: plain(POSTHOG_ENVIRONMENT.HOST),
});

export const featureEnabled = Effect.fnUntraced(function* (
  flag: FeatureFlag,
  userId: string,
  workspaceId?: string,
) {
  const { key, host } = yield* Effect.orDie(projectConfig);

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
