import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import {
  GLYPH_INK,
  GlyphSlot,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { CornerDownRightIcon, ICON_SIZE } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode, useState } from "react";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { MADE_KIND, type MadeThing } from "./message-made-model.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWorkspaceStepOf, type WorkspaceStepOf } from "./workspace-step.js";

const MADE_LEAD_WORDS = "Started";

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

const NOTHING_UNDER: readonly MadeThing[] = [];

function underOf(thing: MadeThing): readonly MadeThing[] {
  return thing.kind === MADE_KIND.PULL_REQUEST ? NOTHING_UNDER : (thing.under ?? NOTHING_UNDER);
}

function chipOf(thing: MadeThing, stepOf: WorkspaceStepOf, doors: MentionDoors): ReactNode {
  const link = madeLink(thing, stepOf);

  return link === undefined ? undefined : linkChip(link.href, link.words, doors);
}

const SHOWN_BEFORE_MORE = 3;
const SHOW_LESS_WORDS = "Show less";

function everyUnder(thing: MadeThing): readonly MadeThing[] {
  return underOf(thing).flatMap((each) => [each, ...everyUnder(each)]);
}

function chipsOf(
  things: readonly MadeThing[],
  stepOf: WorkspaceStepOf,
  doors: MentionDoors,
): ReactNode {
  return things.map((thing) => (
    <Fragment key={thingKey(thing)}>{chipOf(thing, stepOf, doors)}</Fragment>
  ));
}

function MadeChips({
  every,
  stepOf,
  doors,
}: {
  every: readonly MadeThing[];
  stepOf: WorkspaceStepOf;
  doors: MentionDoors;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const hidden = every.length - SHOWN_BEFORE_MORE;

  if (hidden <= 1) return chipsOf(every, stepOf, doors);

  return (
    <>
      {chipsOf(open ? every : every.slice(0, SHOWN_BEFORE_MORE), stepOf, doors)}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        <TextButton aria-expanded={open} onClick={() => setOpen(!open)}>
          <ReplayUnmask>{open ? SHOW_LESS_WORDS : `+${hidden} more`}</ReplayUnmask>
        </TextButton>
      </Text>
    </>
  );
}

export function MessageMadeChips({ made }: { made: readonly MadeThing[] | undefined }): ReactNode {
  const doors = useMentionDoors();
  const stepOf = useWorkspaceStepOf();

  const every = (made ?? NOTHING_UNDER)
    .flatMap((thing) => [thing, ...everyUnder(thing)])
    .filter((thing) => chipOf(thing, stepOf, doors) !== undefined);

  if (every.length === 0) return null;

  return (
    <div className="flex min-w-0 items-start gap-ui-4" data-message-made="">
      <GlyphSlot ink={GLYPH_INK.MUTED} size={ICON_SIZE.SMALL} line>
        <CornerDownRightIcon />
      </GlyphSlot>
      <div className="flex min-w-0 flex-wrap items-center gap-tight-gap">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <ReplayUnmask>{MADE_LEAD_WORDS}</ReplayUnmask>
        </Text>
        <MadeChips every={every} stepOf={stepOf} doors={doors} />
      </div>
    </div>
  );
}
