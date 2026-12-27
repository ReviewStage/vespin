import { signedInAccountId } from "@repo/credentials/snapshot";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { type ChipMarkOf, chipMarkOf } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { allowedAppsQuery, appIconAddress, type MachineAllowedApps } from "../allowed-apps.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useHeldMachineStandings } from "../member-machines.js";
import { useChosenWorkspaceId, useMemberFaces } from "../member-pictures.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";
import { useTaskListMarks } from "./task-windows.js";

const NO_ICONS: ReadonlyMap<string, string> = new Map();

function postedIcons(machines: readonly MachineAllowedApps[]): ReadonlyMap<string, string> {
  const icons = new Map<string, string>();

  for (const look of machines.flatMap((machine) => machine.looks ?? [])) {
    if (look.iconPng === undefined || icons.has(look.app)) continue;
    icons.set(look.app, appIconAddress(look.iconPng));
  }

  return icons;
}

function usePostedAppIcons(): ReadonlyMap<string, string> {
  const acts = useHostActs();
  const accountId = signedInAccountId(useQuery({ ...appStateQuery, select: selectAccount }).data);

  const posted = useQuery({ ...allowedAppsQuery(acts, accountId), select: postedIcons }).data;

  return posted ?? NO_ICONS;
}

const ASKED_ICON_QUERY = "asked-app-icon";

const ASKED_ICON_MISSING_MS = 5 * 60_000;

export function useAskedAppIcon(app: string | undefined): string | undefined {
  const acts = useHostActs();
  const accountId = signedInAccountId(useQuery({ ...appStateQuery, select: selectAccount }).data);

  const reads = accountId !== undefined && app !== undefined;

  const icon = useQuery({
    queryKey: [ASKED_ICON_QUERY, accountId, app],
    queryFn: async () => {
      const answer = await acts[ACT_KIND.HOSTS_APP_ICON]({ app: app ?? "" });

      if ("failure" in answer) throw new Error("The app's icon could not be read.");

      return answer.iconPng ?? null;
    },
    enabled: reads,
    staleTime: (query) =>
      query.state.data === null ? ASKED_ICON_MISSING_MS : Number.POSITIVE_INFINITY,
    retry: false,
  }).data;

  return reads && icon !== undefined && icon !== null ? appIconAddress(icon) : undefined;
}

export function useChipMarks(): ChipMarkOf {
  const marks = useTaskListMarks();

  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const member = useMemberFaces();
  const appIcons = usePostedAppIcons();
  const machines = useHeldMachineStandings(useChosenWorkspaceId());

  return useMemo(() => {
    return (entity) =>
      chipMarkOf(entity, {
        taskStatus: marks.taskStatus,
        agentModel: (agentId) => marks.agent(agentId)?.model,
        managerFace: (agentId) => {
          const agent = marks.agent(agentId);

          return agent?.face === undefined ? undefined : { face: agent.face, working: false };
        },
        member,
        workspace: (slug) => {
          const listed = workspaceOfSlug(workspaces ?? [], slug);

          return listed === undefined ? undefined : switcherWorkspace(listed, false, photos);
        },
        machine: (machineId) => machines?.find((each) => each.id === machineId),
        macAppIcon: (app) => appIcons.get(app),
      });
  }, [marks, workspaces, photos, member, appIcons, machines]);
}
