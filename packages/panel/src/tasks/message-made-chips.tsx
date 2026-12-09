import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { countWords, TERM } from "@repo/features/words";
import { GLYPH_INK, GlyphSlot, TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "@repo/ui";
import { CornerDownRightIcon, ICON_SIZE } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode } from "react";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { MADE_KIND, type MadeFolded, type MadeThing } from "./message-made-model.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWorkspaceStepOf, type WorkspaceStepOf } from "./workspace-step.js";

const MADE_LEAD_WORDS = "Started";
const FOLDED_JOIN = " · ";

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

function foldedWords(folded: MadeFolded | undefined): string | undefined {
  if (folded === undefined) return undefined;

  const words = [
    folded.workers === 0 ? undefined : countWords(folded.workers, TERM.WORKER),
    folded.tasks === 0 ? undefined : countWords(folded.tasks, TERM.TASK),
  ].filter((part) => part !== undefined);

  return words.length === 0 ? undefined : words.join(FOLDED_JOIN);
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

function madeChips(
  made: readonly MadeThing[],
  stepOf: WorkspaceStepOf,
  doors: MentionDoors,
): readonly ReactNode[] {
  return made.flatMap((thing) => {
    const link = madeLink(thing, stepOf);
    const folded = thing.kind === MADE_KIND.PULL_REQUEST ? undefined : foldedWords(thing.folded);

    const chip =
      link === undefined ? undefined : linkChip(link.href, link.words, doors, undefined, folded);

    return chip === undefined ? [] : [<Fragment key={thingKey(thing)}>{chip}</Fragment>];
  });
}

export function MessageMadeChips({ made }: { made: readonly MadeThing[] | undefined }): ReactNode {
  const doors = useMentionDoors();
  const stepOf = useWorkspaceStepOf();
  const chips = made === undefined ? [] : madeChips(made, stepOf, doors);

  if (chips.length === 0) return null;

  return (
    <div className="flex min-w-0 items-start gap-ui-4" data-message-made="">
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        <CornerDownRightIcon />
      </GlyphSlot>
      <div className="flex min-w-0 flex-wrap items-center gap-tight-gap">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <ReplayUnmask>{MADE_LEAD_WORDS}</ReplayUnmask>
        </Text>
        {chips}
      </div>
    </div>
  );
}
