import type { MachineAllowedAppsAnswer } from "@repo/features/host-wire";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions } from "@tanstack/react-query";
import type { useHostActs } from "./host/host-provider.js";

const ALLOWED_APPS_QUERY_ROOT = "machine-allowed-apps";

const ALLOWED_APPS_FRESH_MS = 30_000;

export type MachineAllowedApps = MachineAllowedAppsAnswer["machines"][number];

export function allowedAppsQuery(
  acts: ReturnType<typeof useHostActs>,
  accountId: string | undefined,
  asked = true,
) {
  return queryOptions({
    queryKey: [ALLOWED_APPS_QUERY_ROOT, accountId],
    queryFn: async (): Promise<readonly MachineAllowedApps[]> => {
      const answer = await acts[ACT_KIND.HOSTS_ALLOWED_APPS]({});

      if ("failure" in answer) throw new Error("The apps your machines allow could not be read.");

      return answer.machines;
    },
    enabled: asked && accountId !== undefined,
    staleTime: ALLOWED_APPS_FRESH_MS,
    retry: false,
  });
}

export function appIconAddress(iconPng: string): string {
  return `data:image/png;base64,${iconPng}`;
}
