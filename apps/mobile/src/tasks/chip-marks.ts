// chip-marks.ts -- what the app holds of the entities a chip in a line of words can name, read once for every chip: a task's status, an agent's model or a Manager's face, a member's face, a workspace's tile, an app on a Mac's icon.

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AgentStatus } from "@repo/features/agent-wire";
import { agentGlyphState, GLYPH_STATE } from "@repo/features/glyph-state";
import type { ManagerFace } from "@repo/features/manager-face";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccount, selectExperiment, selectWorkspaces } from "@repo/host/app-state-reads";
import { EXPERIMENT } from "@repo/settings";
import { type ChipMarkOf, chipMarkOf } from "@repo/ui-native";
import type { Collection } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useTaskListCollections } from "../host/host-provider.js";
import { useMemberFaces } from "../member-pictures.js";
import { selectPhotos, switcherWorkspace } from "../workspace-switcher.js";

/** The query the icons the reader's machines posted are kept under, by the account. */
const POSTED_ICONS_QUERY = "posted-app-icons";

/** How long the icons the reader's machines posted stand before a chip reads them again, as the panel's `@` list holds the apps they allow. */
const POSTED_ICONS_FRESH_MS = 30_000;

const NO_ICONS: ReadonlyMap<string, string> = new Map();

/**
 * The icons the reader's own machines posted for the apps they always allow
 * (`hosts.allowedApps`), each as the address it is drawn from, by the app's
 * bundle id or its name, read while the reader has Computer use on, as the
 * panel reads them off the Mac (`useAllowedAppIcon`); none otherwise, or
 * where the read failed. Note that an icon is a 64px PNG the machine drew,
 * so it is drawn from a `data:` address with no read of its own.
 */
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

/** The query an app's icon one of the reader's own Macs answered is kept under, by the account and the app. */
const ASKED_ICON_QUERY = "asked-app-icon";

/** How long an answer of no icon stands before a chip asks again: a Mac may come to answer once it is updated or online. */
const ASKED_ICON_MISSING_MS = 5 * 60_000;

/**
 * An app's icon as one of the reader's own Macs answers for that one app
 * (`hosts.appIcon`), as the address it is drawn from, asked only for an
 * app a chip names and holds no icon for, and only while the reader has
 * Computer use on, as the panel asks it off the Mac (`useAskedAppIcon`);
 * none for no app, until a Mac answers, or where none can. Note that an
 * icon once answered stands for the session, and an answer of none is
 * asked again after a while.
 */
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

/** Whether a Manager's face is the same, character and color, whatever object carries it. */
function sameFace(one: ManagerFace | undefined, other: ManagerFace | undefined): boolean {
  return one?.character === other?.character && one?.color === other?.color;
}

/** Whether an agent's status says the same of whether it works, all a Manager's face shows of it. */
function sameWorking(one: AgentStatus, other: AgentStatus): boolean {
  return isWorking(one) === isWorking(other);
}

/** Whether an agent at `status` is at work, which a Manager's face wears. */
function isWorking(status: AgentStatus): boolean {
  return agentGlyphState(status) === GLYPH_STATE.WORKING;
}

/**
 * A count moved each time a row of `collection` comes, goes, or changes its
 * `field`, by `same` where given, so what reads that field of a few rows by
 * key is made again only then, with nothing built over the rows as it mounts.
 */
function useFieldMoves<Row extends object, Field extends keyof Row>(
  collection: Collection<Row, string>,
  field: Field,
  same: (one: Row[Field], other: Row[Field]) => boolean = Object.is,
): number {
  const moves = useRef(0);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = collection.subscribeChanges((changes) => {
        const moved = changes.some(
          (change) =>
            change.type !== "update" ||
            change.previousValue === undefined ||
            !same(change.previousValue[field], change.value[field]),
        );

        if (!moved) return;
        moves.current += 1;
        heard();
      });

      return () => subscription.unsubscribe();
    },
    [collection, field, same],
  );

  return useSyncExternalStore(subscribe, () => moves.current);
}

/**
 * The mark each chip leads with, as the panel's chips do (`entity-mark.tsx`),
 * from the task list, its agents, the chosen workspace's members, the
 * account's workspaces the app already holds, and the icons the reader's
 * machines posted for the apps they allow, so a chip reads no
 * more than the screens around it. A chip whose entity the app holds none of
 * keeps its kind's glyph.
 */
export function useChipMarks(): ChipMarkOf {
  const collections = useTaskListCollections();

  // Note that a chip's task and agent are read by key as it draws, and the marks, which every message's words read, are made again only as a task's status, an agent's model, or a Manager's face or whether it works moves, all a chip shows of each, so nothing is read over the account's thousands of rows as the root mounts, and a step of a working agent's turn makes none again.
  const statusMoves = useFieldMoves(collections.tasks, "status");
  const modelMoves = useFieldMoves(collections.agents, "model");
  const faceMoves = useFieldMoves(collections.agents, "face", sameFace);
  const workingMoves = useFieldMoves(collections.agents, "status", sameWorking);

  const { data: workspaces } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const member = useMemberFaces();
  const appIcons = usePostedAppIcons();

  return useMemo(() => {
    const { tasks, agents } = collections;

    return (entity) =>
      chipMarkOf(entity, {
        taskStatus: (taskId) => tasks.get(taskId)?.status,
        agentModel: (agentId) => agents.get(agentId)?.model,
        managerFace: (agentId) => {
          const agent = agents.get(agentId);

          return agent?.face === undefined
            ? undefined
            : { face: agent.face, working: isWorking(agent.status) };
        },
        member,
        workspace: (slug) => {
          const listed = workspaceOfSlug(workspaces ?? [], slug);

          return listed === undefined ? undefined : switcherWorkspace(listed, false, photos);
        },
        // Note that a machine posts an app's icon once whichever machine it is on, so the mention's machine picks none of them.
        macAppIcon: (app) => appIcons.get(app),
      });
  }, [
    collections,
    statusMoves,
    modelMoves,
    faceMoves,
    workingMoves,
    workspaces,
    photos,
    member,
    appIcons,
  ]);
}
