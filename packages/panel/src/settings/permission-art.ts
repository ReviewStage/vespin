import { ACT_KIND } from "@repo/host/acts";
import type { MacPermission } from "@repo/settings/mac-permissions";
import { useQuery } from "@tanstack/react-query";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";

export interface PermissionArt {
  readonly appIcon: string | undefined;
  readonly symbolOf: (permission: MacPermission) => string | undefined;
}

const NO_ART: PermissionArt = { appIcon: undefined, symbolOf: () => undefined };

function shownOrNone(image: string): string | undefined {
  return image === "" ? undefined : image;
}

export function usePermissionArt(): PermissionArt {
  const art = useQuery({
    queryKey: [QUERY_ROOT.PERMISSION_ART],
    queryFn: () => askAct(ACT_KIND.PERMISSION_ART),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  }).data;

  if (art === undefined) return NO_ART;

  return {
    appIcon: shownOrNone(art.appIcon),
    symbolOf: (permission) => shownOrNone(art.symbols[permission]),
  };
}
