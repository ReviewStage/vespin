import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { Fragment, type ReactNode } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { linkChip } from "./mention-chip.js";
import { MADE_KIND, type MadeThing } from "./message-made-model.js";
import { useMentionDoors } from "./task-mentions.js";

interface MadeLink {
  readonly href: string;
  readonly words: string;
}

function placeLink(place: LinkDestination, workspace: string): MadeLink {
  const href = linkOf(place, workspace);

  return { href, words: href };
}

function madeLink(thing: MadeThing, workspace: string): MadeLink | undefined {
  switch (thing.kind) {
    case MADE_KIND.TASK:
      return placeLink({ kind: LINK_DESTINATION.TASK, taskId: thing.taskId }, workspace);
    case MADE_KIND.AGENT:
      return placeLink({ kind: LINK_DESTINATION.AGENT, agentId: thing.agentId }, workspace);
    case MADE_KIND.PULL_REQUEST: {
      const number = pullRequestAddressOf(thing.url)?.number;

      return number === undefined ? undefined : { href: thing.url, words: `#${number}` };
    }
  }
}

export function useAgentWorkspaceStep(agentId: string): string | undefined {
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces?.find((each) => each.id === workspaceId);

  return workspace?.slug ?? workspace?.id;
}

function thingKey(thing: MadeThing): string {
  switch (thing.kind) {
    case MADE_KIND.TASK:
      return thing.taskId;
    case MADE_KIND.AGENT:
      return thing.agentId;
    case MADE_KIND.PULL_REQUEST:
      return thing.url;
  }
}

export function MessageMadeChips({
  managerId,
  made,
}: {
  managerId: string;
  made: readonly MadeThing[] | undefined;
}): ReactNode {
  const doors = useMentionDoors();
  const workspace = useAgentWorkspaceStep(managerId);

  if (made === undefined || made.length === 0 || workspace === undefined) return null;

  return (
    <div className="flex flex-wrap items-center gap-tight-gap" data-message-made="">
      {made.map((thing) => {
        const link = madeLink(thing, workspace);
        const chip = link === undefined ? undefined : linkChip(link.href, link.words, doors);

        return <Fragment key={thingKey(thing)}>{chip}</Fragment>;
      })}
    </div>
  );
}
