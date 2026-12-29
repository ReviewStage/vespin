import type { GitHubPerson, ReactionGroup } from "@repo/features/agent-wire";
import {
  ADD_REACTION_WORDS,
  REACTION_FACES,
  reactedWho,
  reactedWords,
} from "@repo/features/pull-request-model";
import {
  PULL_REQUEST_ACTION,
  REACTION,
  type Reaction,
} from "@repo/features/pull-request-write-wire";
import {
  AnchoredPopover,
  IconButton,
  POPOVER_ALIGN,
  POPOVER_PANEL_LOOK,
  POPOVER_WIDTH,
  PopoverPanel,
  ReactionButton,
  ReactionChip,
  ReactionRow,
  Tooltip,
} from "@repo/ui";
import { SmilePlusIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ACTOR_KIND, actorName, githubActor, personActor } from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import { useMemberDirectory } from "../member-directory.js";
import { noop, useThreadWriting } from "./pull-request-thread-actions.js";
import { PullRequestWriteNote, usePullRequestReacting } from "./pull-request-writes.js";

const REACTION_ORDER: readonly Reaction[] = Object.values(REACTION);

const ADD_REACTION = ADD_REACTION_WORDS;

function useIsMine(): (reaction: ReactionGroup) => boolean {
  const { members, readerId, former } = useMemberDirectory();

  const isYou = (person: GitHubPerson) => {
    const actor = githubActor(person, { members, readerId, former });

    return actor.kind === ACTOR_KIND.PERSON && actor.you;
  };

  return (reaction) => reaction.mine ?? (reaction.by ?? []).some(isYou);
}

const READER_WORDS = "You";

function ReactionPill({
  reaction,
  mine,
  onPress,
}: {
  reaction: ReactionGroup;
  mine: boolean;
  onPress: (() => void) | undefined;
}): React.JSX.Element {
  const { members, readerId, former } = useMemberDirectory();
  const face = REACTION_FACES[reaction.content];

  const actors = (reaction.by ?? []).map((person) =>
    githubActor(person, { members, readerId, former }),
  );

  const named = actors.some((actor) => actor.kind === ACTOR_KIND.PERSON && actor.you);
  const lead = mine && !named ? [READER_WORDS] : [];

  const names = [
    ...lead,
    ...actors.map((actor, at) => actorName(actor, { sentence: lead.length + at > 0 })),
  ];

  const reader =
    lead.length > 0
      ? [personActor({ userId: readerId ?? "", name: READER_WORDS }, members, readerId, former)]
      : [];

  const others = reaction.count - names.length;

  const reactors = [
    ...[...reader, ...actors].map((actor, at) => <ActorRef key={at} actor={actor} chip />),
    ...(others > 0 ? [`${others} more`] : []),
  ];

  return (
    <ReactionChip
      emoji={face.emoji}
      count={reaction.count}
      label={reactedWords(names, reaction.count, face.name)}
      card={{
        who: reactedWho(names, reaction.count),
        what: `reacted with ${face.name}`,
        reactors,
      }}
      reacted={mine}
      onPress={onPress}
    />
  );
}

const PICKER_STEP = new Map([
  ["ArrowRight", 1],
  ["ArrowLeft", -1],
]);

function AddReaction({
  mine,
  onPick,
}: {
  mine: ReadonlySet<Reaction>;
  onPick: (content: Reaction) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = PICKER_STEP.get(event.key);

    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? REACTION_ORDER.length - 1
          : step === undefined
            ? undefined
            : (at + step + REACTION_ORDER.length) % REACTION_ORDER.length;

    if (next === undefined) return;
    event.preventDefault();
    setAt(next);
    root.current
      ?.querySelectorAll<HTMLButtonElement>(".pull-request-reaction-choices button")
      [next]?.focus();
  };

  return (
    <div className="relative flex" ref={root}>
      <Tooltip label={ADD_REACTION} fixedCopy>
        <ReactionButton
          ref={trigger}
          icon={<SmilePlusIcon aria-hidden="true" />}
          label={ADD_REACTION}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => {
            setAt(0);
            setOpen(!open);
          }}
        />
      </Tooltip>
      <AnchoredPopover open={open} align={POPOVER_ALIGN.START} width={POPOVER_WIDTH.FIT}>
        <PopoverPanel
          open={open}
          id={panelId}
          title={ADD_REACTION}
          look={POPOVER_PANEL_LOOK.MENU}
          initialFocus={first}
          onDismiss={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        >
          <div
            className="pull-request-reaction-choices flex flex-wrap gap-list-gap p-tight-gap"
            role="toolbar"
            aria-label={ADD_REACTION}
            onKeyDown={move}
          >
            {REACTION_ORDER.map((content, index) => (
              <Tooltip key={content} label={REACTION_FACES[content].item} fixedCopy>
                <IconButton
                  ref={index === 0 ? first : undefined}
                  icon={
                    <span className="text-dialog leading-none" aria-hidden="true">
                      {REACTION_FACES[content].emoji}
                    </span>
                  }
                  label={REACTION_FACES[content].item}
                  pressed={mine.has(content)}
                  tabbable={index === at}
                  onClick={() => {
                    onPick(content);
                    close();
                  }}
                />
              </Tooltip>
            ))}
          </div>
        </PopoverPanel>
      </AnchoredPopover>
    </div>
  );
}

export function Reactions({
  reactions,
  subject,
}: {
  reactions: readonly ReactionGroup[] | undefined;
  subject?: string | undefined;
}): React.JSX.Element | null {
  const isMine = useIsMine();
  const writing = useThreadWriting();
  const reacting = usePullRequestReacting(writing?.onWritten ?? noop);
  const drawn = reactions ?? [];
  const pressable = writing !== undefined && subject !== undefined;

  if (drawn.length === 0 && !pressable) return null;
  const mine = new Set(drawn.flatMap((reaction) => (isMine(reaction) ? [reaction.content] : [])));

  const send = (content: Reaction) => {
    if (subject === undefined) return;
    reacting.react({
      action: mine.has(content)
        ? PULL_REQUEST_ACTION.REMOVE_REACTION
        : PULL_REQUEST_ACTION.ADD_REACTION,
      subject,
      content,
    });
  };

  return (
    <div className="pt-tight-gap">
      <ReactionRow>
        {drawn.map((reaction) => (
          <ReactionPill
            key={reaction.content}
            reaction={reaction}
            mine={mine.has(reaction.content)}
            onPress={pressable ? () => send(reaction.content) : undefined}
          />
        ))}
        {pressable ? <AddReaction mine={mine} onPick={send} /> : null}
      </ReactionRow>
      <PullRequestWriteNote writes={reacting} className="pull-request-reaction-note" />
    </div>
  );
}
