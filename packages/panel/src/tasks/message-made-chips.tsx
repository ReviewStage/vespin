import { ENTITY_KIND, type EntityKind } from "@repo/features/entity-kind";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import {
  MADE_KIND,
  MADE_LEAD_WORDS,
  MADE_LINES_BEFORE_MORE,
  MADE_SHOWN_INLINE,
  type MadeLine,
  type MadeThing,
  madeCountsWords,
  madeLines,
  madeThingKey,
} from "@repo/features/message-made-model";
import {
  CaptionChips,
  CaptionChipsFold,
  CaptionChipsLine,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextButton,
} from "@repo/ui";
import { CornerDownRightIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { Fragment, type ReactNode, useState } from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWorkspaceStepOf, type WorkspaceStepOf } from "./workspace-step.js";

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

    case MADE_KIND.THREAD: {
      const link = placeLink(
        thing.taskId === null
          ? { kind: LINK_DESTINATION.INBOX_ITEM, agentId: thing.agentId, itemId: thing.itemId }
          : { kind: LINK_DESTINATION.INBOX_ITEM, taskId: thing.taskId, itemId: thing.itemId },
        stepOf(thing.workspaceId),
      );

      return link === undefined ? undefined : { ...link, words: thing.title };
    }
  }
}

const NOTHING_UNDER: readonly MadeThing[] = [];

function chipOf(thing: MadeThing, stepOf: WorkspaceStepOf, doors: MentionDoors): ReactNode {
  const link = madeLink(thing, stepOf);

  return link === undefined ? undefined : linkChip(link.href, link.words, doors);
}

const SHOW_LESS_WORDS = "Show less";
const showMoreWords = (count: number): string => `Show ${count} more`;

const KIND_ENTITY = {
  [MADE_KIND.TASK]: ENTITY_KIND.PLAN,
  [MADE_KIND.AGENT]: ENTITY_KIND.AGENT,
  [MADE_KIND.PULL_REQUEST]: ENTITY_KIND.PULL_REQUEST,
  [MADE_KIND.THREAD]: ENTITY_KIND.INBOX_ITEM,
} as const satisfies Record<MadeThing["kind"], EntityKind>;

function chipsOf(
  things: readonly MadeThing[],
  stepOf: WorkspaceStepOf,
  doors: MentionDoors,
): ReactNode {
  return things.map((thing) => (
    <Fragment key={madeThingKey(thing)}>{chipOf(thing, stepOf, doors)}</Fragment>
  ));
}

function MadeLines({
  lines,
  stepOf,
  doors,
}: {
  lines: readonly MadeLine[];
  stepOf: WorkspaceStepOf;
  doors: MentionDoors;
}): ReactNode {
  const [more, setMore] = useState(false);
  const hidden = lines.length - MADE_LINES_BEFORE_MORE;
  const shown = more || hidden <= 0 ? lines : lines.slice(0, MADE_LINES_BEFORE_MORE);

  return (
    <>
      {shown.map(({ thing, follows }) => (
        <CaptionChipsLine
          key={madeThingKey(thing)}
          glyph={<EntityGlyph kind={KIND_ENTITY[thing.kind]} />}
          subject={chipOf(thing, stepOf, doors)}
          follows={follows.length === 0 ? undefined : chipsOf(follows, stepOf, doors)}
        />
      ))}
      {hidden > 0 ? (
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <TextButton aria-expanded={more} onClick={() => setMore(!more)}>
            <ReplayUnmask>{more ? SHOW_LESS_WORDS : showMoreWords(hidden)}</ReplayUnmask>
          </TextButton>
        </Text>
      ) : null}
    </>
  );
}

function MadeFold({
  lines,
  every,
  stepOf,
  doors,
}: {
  lines: readonly MadeLine[];
  every: readonly MadeThing[];
  stepOf: WorkspaceStepOf;
  doors: MentionDoors;
}): ReactNode {
  const [open, setOpen] = useState(false);

  return (
    <CaptionChipsFold
      glyph={<CornerDownRightIcon />}
      lead={<ReplayUnmask>{MADE_LEAD_WORDS}</ReplayUnmask>}
      summary={<ReplayUnmask>{madeCountsWords(every)}</ReplayUnmask>}
      open={open}
      onToggle={() => setOpen(!open)}
      data-message-made=""
    >
      <MadeLines lines={lines} stepOf={stepOf} doors={doors} />
    </CaptionChipsFold>
  );
}

export function MessageMadeChips({ made }: { made: readonly MadeThing[] | undefined }): ReactNode {
  const doors = useMentionDoors();
  const stepOf = useWorkspaceStepOf();
  const drawn = (thing: MadeThing) => chipOf(thing, stepOf, doors) !== undefined;

  const lines = madeLines(made ?? NOTHING_UNDER, drawn);

  const every = lines.flatMap(({ thing, follows }) => [thing, ...follows]);

  if (every.length === 0) return null;

  if (every.length > MADE_SHOWN_INLINE) {
    return <MadeFold lines={lines} every={every} stepOf={stepOf} doors={doors} />;
  }

  return (
    <CaptionChips
      glyph={<CornerDownRightIcon />}
      lead={<ReplayUnmask>{MADE_LEAD_WORDS}</ReplayUnmask>}
      data-message-made=""
    >
      {chipsOf(every, stepOf, doors)}
    </CaptionChips>
  );
}
