import type { FeatureFlag } from "@repo/features/feature-flags";
import { ConfigProvider } from "effect";
import { beforeEach, vi } from "vitest";
import { WORKSPACE_GROUP_TYPE } from "../events/events.js";
import { POSTHOG_ENVIRONMENT } from "../providers/posthog.js";

export const posthogConfigured = ConfigProvider.layer(
  ConfigProvider.fromEnvRecord({ [POSTHOG_ENVIRONMENT.PROJECT_API_KEY]: "phc_project" }),
);

export function posthogServing(flag: FeatureFlag) {
  const on = new Set<string>();

  const answered = async (url: string, init?: RequestInit) => {
    if (!new URL(url).pathname.startsWith("/flags")) return Response.json({});
    const asked = JSON.parse(String(init?.body));

    const enabled = [asked.distinct_id, asked.groups?.[WORKSPACE_GROUP_TYPE]].some((id) =>
      on.has(id),
    );

    return Response.json({
      flags: { [flag]: { key: flag, enabled, reason: {}, metadata: { id: 1, version: 1 } } },
      errorsWhileComputingFlags: false,
    });
  };

  beforeEach(() => void vi.stubGlobal("fetch", answered));

  return (id: string, turned: boolean) => void (turned ? on.add(id) : on.delete(id));
}
