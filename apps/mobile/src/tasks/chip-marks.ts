import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AgentStatus } from "@repo/features/agent-wire";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectExperiment, selectWorkspaces } from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { type ChipMarkOf, chipMarkOf } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useMemberFaces } from "../member-pictures.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";
import { useTaskListMarks } from "./task-windows.js";

const POSTED_ICONS_QUERY = "posted-app-icons";

const POSTED_ICONS_FRESH_MS = 30_000;

const NO_ICONS: ReadonlyMap<string, string> = new Map();

function usePostedAppIcons(): ReadonlyMap<string, string> {
  const acts = useHostActs();
  const accountId = signedInAccountId(useQuery({ ...appStateQuery, select: selectAccount }).data);

  const computerUse =
    useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.COMPUTER_USE) }).data === true;

  const posted = useQuery({
    queryKey: [POSTED_ICONS_QUERY, accountId],
    queryFn: async () => {
      const answer = await acts[ACT_KIND.HOSTS_ALLOWED_APPS]({});

      if ("failure" in answer) throw new Error("The apps your machines allow could not be read.");
      const icons = new Map<string, string>();

      for (const look of answer.machines.flatMap((machine) => machine.looks ?? [])) {
        if (look.iconPng === undefined || icons.has(look.app)) continue;
        icons.set(look.app, `data:image/png;base64,${look.iconPng}`);
      }

      return icons;
    },
    enabled: computerUse && accountId !== undefined,
    staleTime: POSTED_ICONS_FRESH_MS,
    retry: false,
  }).data;

  return computerUse ? (posted ?? NO_ICONS) : NO_ICONS;
}

const ASKED_ICON_QUERY = "asked-app-icon";

const ASKED_ICON_MISSING_MS = 5 * 60_000;

export function useAskedAppIcon(app: string | undefined): string | undefined {
  const acts = useHostActs();
  const accountId = signedInAccountId(useQuery({ ...appStateQuery, select: selectAccount }).data);

  const computerUse =
    useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.COMPUTER_USE) }).data === true;

  const reads = computerUse && accountId !== undefined && app !== undefined;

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

  return reads && icon !== undefined && icon !== null ? `data:image/png;base64,${icon}` : undefined;
}

function isWorking(status: AgentStatus): boolean {
  return agentGlyphState(status) === GLYPH_STATE.WORKING;
}

export function useChipMarks(): ChipMarkOf {
  const marks = useTaskListMarks();

  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const member = useMemberFaces();
  const appIcons = usePostedAppIcons();

  return useMemo(() => {
    return (entity) =>
      chipMarkOf(entity, {
        taskStatus: marks.taskStatus,
        agentModel: (agentId) => marks.agent(agentId)?.model,
        managerFace: (agentId) => {
          const agent = marks.agent(agentId);

          return agent?.face === undefined
            ? undefined
            : { face: agent.face, working: isWorking(agent.status) };
        },
        member,
        workspace: (slug) => {
          const listed = workspaceOfSlug(workspaces ?? [], slug);

          return listed === undefined ? undefined : switcherWorkspace(listed, false, photos);
        },
        macAppIcon: (app) => appIcons.get(app),
      });
  }, [marks, workspaces, photos, member, appIcons]);
}
