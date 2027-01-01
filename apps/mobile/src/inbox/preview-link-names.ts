import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { InboxRow } from "@repo/features/inbox-digest";
import { inboxPreviewPlaces } from "@repo/features/inbox-list-model";
import { LINK_DESTINATION, type ReadLink, taskNumberOf } from "@repo/features/link-grammar";
import { mentionedAgentNames } from "@repo/features/model-label";
import { type PlainLinkNames, placesSpelledIn } from "@repo/features/place-chip-model";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import { useMemo } from "react";
import { useFeatureFlag } from "../early-access.js";
import { useAppState } from "../host/use-app-state.js";

import { useMemberFaces } from "../member-pictures.js";
import { useAgentRowsOf, useTaskRowsOf, useTaskWindow } from "../tasks/task-windows.js";

const NO_PLACES: readonly ReadLink[] = [];

const NONE: ReadonlyMap<string, string> = new Map();

interface LineIds {
  readonly tasks: readonly string[];
  readonly numbers: readonly number[];
  readonly agents: readonly string[];
  readonly people: readonly string[];
}

function lineIdsOf(places: readonly ReadLink[]): LineIds {
  const tasks: string[] = [];
  const numbers: number[] = [];
  const agents: string[] = [];
  const people: string[] = [];

  for (const { place } of places) {
    const number = taskNumberOf(place);

    if (number !== undefined) numbers.push(number);
    else if ("taskId" in place) tasks.push(place.taskId);

    if ("agentId" in place) agents.push(place.agentId);

    if (place.kind === LINK_DESTINATION.PERSON) people.push(place.userId);
  }

  return { tasks, numbers, agents, people };
}

function usePlainLinkNames(places: readonly ReadLink[]): PlainLinkNames | undefined {
  const ids = useMemo(() => lineIdsOf(places), [places]);
  const byId = useTaskRowsOf(ids.tasks);
  const agentRows = useAgentRowsOf(ids.agents);
  const workspaces = useAppState(selectWorkspaces);
  const member = useMemberFaces();
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME);

  const byNumber = useTaskWindow(
    ids.numbers.length === 0 ? undefined : { kind: TASK_WINDOW.NUMBERS, numbers: ids.numbers },
  );

  return useMemo(() => {
    if (places.length === 0) return undefined;
    const taskNames = new Map([...byId, ...byNumber].map((task) => [task.id, task.name]));

    const people = new Map(
      ids.people.flatMap((userId) => {
        const name = member(userId)?.name;

        return name === undefined ? [] : [[userId, name] as const];
      }),
    );

    return {
      known: {
        tasks: taskNames,
        agents: new Map(
          agentRows.map((agent) => [agent.id, mentionedAgentNames(agent, personalNames).name]),
        ),
        agentModels: NONE,
        pages: NONE,
        inboxItems: NONE,
        people,
        automations: NONE,
      },
      taskIdOf: ({ workspace, number }) => {
        const named = workspaceOfSlug(workspaces ?? [], workspace);

        return byNumber.find((task) => task.workspaceId === named?.id && task.number === number)
          ?.id;
      },
    };
  }, [places, byId, byNumber, agentRows, personalNames, ids.people, member, workspaces]);
}

export function useRowLinkNames(item: InboxRow | undefined): PlainLinkNames | undefined {
  const places = useMemo(
    () =>
      item === undefined
        ? NO_PLACES
        : [...placesSpelledIn(item.title), ...inboxPreviewPlaces(item)],
    [item],
  );

  return usePlainLinkNames(places);
}

export function useTitleLinkNames(title: string): PlainLinkNames | undefined {
  const places = useMemo(() => placesSpelledIn(title), [title]);

  return usePlainLinkNames(places);
}
