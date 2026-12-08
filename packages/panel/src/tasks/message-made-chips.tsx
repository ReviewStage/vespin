import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { Fragment, type ReactNode } from "react";
import { useWorkspaceStepOf, type WorkspaceStepOf } from "./agent-workspace-step.js";
import { linkChip } from "./mention-chip.js";
import { MADE_KIND, type MadeThing } from "./message-made-model.js";
import { useMentionDoors } from "./task-mentions.js";

interface MadeLink {
  readonly href: string;
  readonly words: string;
}

function placeLink(place: LinkDestination, workspace: string | undefined): MadeLink | undefined {
  if (workspace === undefined) return undefined;
  const href = linkOf(place, workspace);

  return { href, words: href };
}

function madeLink(thing: MadeThing, stepOf: WorkspaceStepOf): MadeLink | undefined {
  switch (thing.kind) {
    case MADE_KIND.TASK:
      return placeLink(
        { kind: LINK_DESTINATION.TASK, taskId: thing.taskId },
        stepOf(thing.workspaceId),
      );
    case MADE_KIND.AGENT:
      return placeLink(
        { kind: LINK_DESTINATION.AGENT, agentId: thing.agentId },
        stepOf(thing.workspaceId),
      );
    case MADE_KIND.PULL_REQUEST: {
      const number = pullRequestAddressOf(thing.url)?.number;

      return number === undefined ? undefined : { href: thing.url, words: `#${number}` };
    }
  }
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

export function MessageMadeChips({ made }: { made: readonly MadeThing[] | undefined }): ReactNode {
  const doors = useMentionDoors();
  const stepOf = useWorkspaceStepOf();

  if (made === undefined || made.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-tight-gap" data-message-made="">
      {made.map((thing) => {
        const link = madeLink(thing, stepOf);
        const chip = link === undefined ? undefined : linkChip(link.href, link.words, doors);

        return <Fragment key={thingKey(thing)}>{chip}</Fragment>;
      })}
    </div>
  );
}
