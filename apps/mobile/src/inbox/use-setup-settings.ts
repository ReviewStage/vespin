import type { SetupDestination } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER, integrationProviderFromWire } from "@repo/features/integration-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { setupPlaceOf } from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import {
  isRepositorySubPage,
  SETTINGS_SECTION,
  SETTINGS_VIEW,
} from "@repo/settings/settings-views";

import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useAppState } from "../host/use-app-state.js";
import { openInSafari } from "../open-link.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { phonePage, phoneRowOf } from "../settings-pages.js";

const NO_WORKSPACES: readonly Workspace[] = [];

const WEB_ONLY_ROWS: ReadonlySet<string> = new Set([
  SETTINGS_SEARCH_ROW.MACHINE_DEFAULT,
  SETTINGS_SEARCH_ROW.MACHINE_COMMANDS,
  SETTINGS_SEARCH_ROW.MACHINE_APPS,
  SETTINGS_SEARCH_ROW.HOSTS,
]);

function drawnOnPhone(key: string, anchor: string | undefined): boolean {
  return !WEB_ONLY_ROWS.has(key) && (anchor === undefined || !WEB_ONLY_ROWS.has(anchor));
}

interface SetupDestined {
  readonly key: string;
  readonly destination?: SetupDestination | undefined;
}

export function useSetupSettings(): (asked: SetupDestined) => (() => void) | undefined {
  const router = useRouter();
  const workspaces = useAppState(selectWorkspaces);
  const { chosen, choose } = useChosenWorkspace(workspaces ?? NO_WORKSPACES);

  return useCallback(
    (asked: SetupDestined) => {
      const { key } = asked;
      const place = setupPlaceOf(asked);

      if (place === undefined) return undefined;
      const { link } = place;

      const destined = (workspaces ?? NO_WORKSPACES).find(
        (workspace) => workspace.id === link.workspaceId,
      );

      if (link.workspaceId !== undefined && destined === undefined) return undefined;

      const workspace = destined ?? chosen;

      const repositories = place.anchor === SETTINGS_SECTION.GITHUB_REPOSITORIES;

      const provider =
        link.sub !== undefined && !isRepositorySubPage(link.sub)
          ? link.sub
          : repositories
            ? INTEGRATION_PROVIDER.GITHUB
            : integrationProviderFromWire(key);

      const onAppPage =
        link.page === SETTINGS_VIEW.CONNECTED_ACCOUNTS ||
        (link.page === SETTINGS_VIEW.WORKSPACE && (link.sub !== undefined || repositories));

      if (onAppPage && provider !== undefined) {
        return () => {
          if (destined !== undefined) choose(destined.id);
          router.push({ pathname: SETTINGS_ROUTE.INTEGRATION, params: { provider } });
        };
      }

      const page = drawnOnPhone(key, place.anchor)
        ? phonePage(phoneRowOf(link.page, place.anchor))
        : undefined;

      if (page !== undefined) {
        return () => {
          if (destined !== undefined) choose(destined.id);
          router.push(page.route, { withAnchor: true });
        };
      }

      if (workspace === undefined) return undefined;

      return () =>
        openInSafari(
          linkOf(
            link.sub === undefined
              ? { kind: LINK_DESTINATION.SETTINGS, page: link.page }
              : { kind: LINK_DESTINATION.SETTINGS, page: link.page, sub: link.sub },
            linkWorkspaceStep(workspace.id, workspaces ?? NO_WORKSPACES),
          ),
        );
    },
    [router, chosen, choose, workspaces],
  );
}
