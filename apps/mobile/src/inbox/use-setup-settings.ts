import type { SetupDestination } from "@repo/features/inbox-wire";
import {
  type IntegrationProvider,
  integrationProviderFromWire,
} from "@repo/features/integration-wire";
import { LINK_DESTINATION, linkOf, linkWorkspaceStep } from "@repo/features/link-grammar";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { setupPlaceOf } from "@repo/settings/setting-tiers";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import {
  isRepositorySubPage,
  SETTINGS_VIEW,
  type SettingsView,
  TOUCH_GIT_FIELDS,
  TOUCH_PREFERENCE_FIELDS,
} from "@repo/settings/settings-views";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { appStateQuery } from "../host/app-state-query.js";
import { openInSafari } from "../open-link.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { phonePage } from "../settings-pages.js";

const NO_WORKSPACES: readonly Workspace[] = [];

const PHONE_ROWS: Partial<Record<SettingsView, ReadonlySet<string>>> = {
  [SETTINGS_VIEW.PREFERENCES]: new Set(Object.values(TOUCH_PREFERENCE_FIELDS).flat()),
  [SETTINGS_VIEW.GIT]: new Set(TOUCH_GIT_FIELDS),
};

const WEB_ONLY_ROWS: ReadonlySet<string> = new Set([
  SETTINGS_SEARCH_ROW.ALWAYS_ALLOWED,
  SETTINGS_SEARCH_ROW.MACHINE_DEFAULT,
  SETTINGS_SEARCH_ROW.MACHINE_COMMANDS,
  SETTINGS_SEARCH_ROW.MACHINE_APPS,
  SETTINGS_SEARCH_ROW.HOSTS,
]);

function drawnOnPhone(page: SettingsView, key: string, anchor: string | undefined): boolean {
  if (WEB_ONLY_ROWS.has(key) || (anchor !== undefined && WEB_ONLY_ROWS.has(anchor))) return false;

  const rows = PHONE_ROWS[page];

  return rows === undefined || rows.has(key) || (anchor !== undefined && rows.has(anchor));
}

interface SetupDestined {
  readonly key: string;
  readonly destination?: SetupDestination | undefined;
}

export function useSetupSettings(
  connectionOf: (provider: IntegrationProvider) => string | undefined,
): (asked: SetupDestined) => (() => void) | undefined {
  const router = useRouter();
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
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

      const provider =
        link.sub !== undefined && !isRepositorySubPage(link.sub)
          ? link.sub
          : integrationProviderFromWire(key);

      if (link.page === SETTINGS_VIEW.CONNECTED_ACCOUNTS && provider !== undefined) {
        const connection = connectionOf(provider);

        return connection === undefined
          ? () => router.push(SETTINGS_ROUTE.CONNECTED_ACCOUNTS)
          : () => router.push({ pathname: SETTINGS_ROUTE.INTEGRATION, params: { connection } });
      }

      const page = drawnOnPhone(link.page, key, place.anchor) ? phonePage(link.page) : undefined;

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
    [router, chosen, choose, workspaces, connectionOf],
  );
}
