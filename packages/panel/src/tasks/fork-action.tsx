import { notOnHostYetWords } from "@repo/features/agent-failure-words";
import {
  type AgentFork,
  FORK_WORDS,
  forksOf,
  messageOpening,
} from "@repo/features/agent-fork-model";
import type { AgentSummary, MessageAttachment } from "@repo/features/agent-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { ModelChoice } from "@repo/features/models-wire";
import { SUGGESTION_LEAD } from "@repo/features/reply-button-wire";
import type { DraftSuggestion } from "@repo/features/suggestion-model";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import {
  CARD_CORNER,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  IconButton,
  NOTE_LINE_LOOK,
  NoteLine,
  ONE_LINE_END,
  OneLine,
  TextButton,
  Tooltip,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { ArrowRightIcon, SplitIcon, XIcon } from "lucide-react";
import { createContext, Fragment, type ReactNode, useContext } from "react";
import { ActorRef } from "../actor-ref.js";
import { MessageAction } from "../ai-elements/message.js";
import { agentActor, agentName } from "./agent-model.js";
import type { TranscriptCards } from "./agent-tab.js";
import type { AgentsControl } from "./use-agents.js";
import { useOpenPlace } from "./use-open-link.js";

interface ForkDoors {
  readonly onFork: ((messageId: string, words: string) => void) | undefined;
  readonly forkedTo: (messageId: string) => readonly ReactNode[];
  readonly onContinue?: ContinueDoor | undefined;
  readonly onSuggest?: SuggestDoor | undefined;
  readonly unavailable?: string | undefined;
}

export type ContinueDoor = (words: string, attachments: readonly MessageAttachment[]) => void;

export type SuggestDoor = (
  suggestion: DraftSuggestion,
  words: string,
  choice: ModelChoice | undefined,
) => void;

const ForkContext = createContext<ForkDoors | undefined>(undefined);

const ForkOfferedContext = createContext(false);

export function ForkProvider({
  value,
  children,
}: {
  value: ForkDoors | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <ForkContext value={value}>
      <ForkOfferedContext value={value?.onFork !== undefined || value?.unavailable !== undefined}>
        {children}
      </ForkOfferedContext>
    </ForkContext>
  );
}

export function useContinueDoor(): ContinueDoor | undefined {
  return useContext(ForkContext)?.onContinue;
}

export function useTakeoverUnavailable(): string | undefined {
  return useContext(ForkContext)?.unavailable;
}

export function useSuggestDoor(): SuggestDoor | undefined {
  return useContext(ForkContext)?.onSuggest;
}

function bareActor(
  agentId: string,
  known: AgentSummary | undefined,
  title: string | null = null,
): Actor {
  if (known !== undefined) return agentActor(known, agentName(known, undefined));

  return {
    kind: ACTOR_KIND.AGENT,
    agentId,
    name: title ?? TAB_WORDS.AGENT,
    provider: undefined,
    state: ACTOR_STATE.REST,
  };
}

function agentChip(
  agentId: string,
  known: AgentSummary | undefined,
  cards: TranscriptCards | undefined,
  open: ((agentId: string) => void) | undefined,
  title: string | null = null,
): ReactNode {
  const target: ToolTarget = { kind: TOOL_TARGET.AGENT, agent: agentId };
  const actor = cards?.agent?.(agentId) ?? bareActor(agentId, known, title);

  return (
    <ActorRef
      actor={actor}
      card={cards?.target(target)}
      onOpen={open === undefined ? undefined : () => open(agentId)}
    />
  );
}

function takeoverUnavailable(agent: AgentSummary, me: string | undefined): string | undefined {
  if (agent.takeoverUnavailable !== true) return undefined;
  const own = me !== undefined && agent.startedBy?.userId === me;

  return notOnHostYetWords(own ? agent.mac?.name : undefined);
}

export function agentForkDoors(input: {
  agent: AgentSummary;
  control: Pick<AgentsControl, "agents" | "archived" | "me">;
  onFork: ((fork: AgentFork) => void) | undefined;
  onContinue?:
    | ((agentId: string, words: string, attachments: readonly MessageAttachment[]) => void)
    | undefined;
  onSuggest?: SuggestDoor | undefined;
  cards: TranscriptCards | undefined;
  onOpenTarget: ((target: ToolTarget) => void) | undefined;
}): ForkDoors {
  const { agent, control, onFork, onContinue, onSuggest, cards, onOpenTarget } = input;
  const listed = [...(control.agents ?? []), ...(control.archived ?? [])];
  const listedIds = new Set(listed.map((each) => each.id));
  const forks = new Map(forksOf(listed, agent.id));
  const named = agent.continuedBy ?? [];

  for (const each of named) {
    if (each.messageId === undefined || listed.some((one) => one.id === each.agentId)) continue;
    forks.set(each.messageId, [...(forks.get(each.messageId) ?? []), each.agentId]);
  }

  const opens = (agentId: string) => listedIds.has(agentId);
  const drafts = agent.archivedAt === undefined;
  const unavailable = takeoverUnavailable(agent, control.me);
  const takesOver = drafts && unavailable === undefined;
  const forkable = onFork !== undefined && takesOver;

  const open =
    onOpenTarget === undefined
      ? undefined
      : (agentId: string) => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agentId });

  return {
    onFork: forkable
      ? (messageId, words) =>
          onFork({ agentId: agent.id, messageId, opening: messageOpening(words) })
      : undefined,
    onContinue:
      onContinue !== undefined && takesOver
        ? (words, attachments) => onContinue(agent.id, words, attachments)
        : undefined,
    onSuggest: drafts ? onSuggest : undefined,
    unavailable: drafts ? unavailable : undefined,
    forkedTo: (messageId) =>
      (forks.get(messageId) ?? []).map((agentId) => (
        <Fragment key={agentId}>
          {agentChip(
            agentId,
            listed.find((each) => each.id === agentId),
            cards,
            opens(agentId) ? open : undefined,
            named.find((each) => each.agentId === agentId)?.title ?? null,
          )}
        </Fragment>
      )),
  };
}

export function useForkOffered(): boolean {
  return useContext(ForkOfferedContext);
}

export function ForkMessageAction({
  messageId,
  words,
}: {
  messageId: string;
  words: string;
}): ReactNode {
  const doors = useContext(ForkContext);
  const onFork = doors?.onFork;

  if (onFork === undefined) {
    if (doors?.unavailable === undefined) return null;

    return (
      <MessageAction
        label={FORK_WORDS.ACTION}
        tooltip={`${FORK_WORDS.ACTION}: ${doors.unavailable}`}
        disabled
        onClick={() => undefined}
      >
        <SplitIcon />
      </MessageAction>
    );
  }

  return (
    <MessageAction
      label={FORK_WORDS.ACTION}
      tooltip={FORK_WORDS.ACTION}
      onClick={() => onFork(messageId, words)}
    >
      <SplitIcon />
    </MessageAction>
  );
}

export function ForkedToLine({ messageId }: { messageId: string }): ReactNode {
  const chips = useContext(ForkContext)?.forkedTo(messageId) ?? [];

  if (chips.length === 0) return null;

  return (
    <NoteLine look={NOTE_LINE_LOOK.TRAIL} glyph={<SplitIcon />} data-forked-to="">
      <span>{FORK_WORDS.TO}</span>
      {chips.map((chip, index) => (
        <span key={index} className="inline-flex items-center">
          {chip}
          {index === chips.length - 1 ? null : <span aria-hidden="true">,</span>}
        </span>
      ))}
    </NoteLine>
  );
}

const DROP_SUGGESTION = "Drop the suggestion";

function DraftStarterCard({
  glyph,
  marks,
  drop,
  onDrop,
  children,
}: {
  glyph?: ReactNode;
  marks: Readonly<Record<`data-${string}`, string | undefined>>;
  drop: string;
  onDrop: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="draft-fork-dock">
      <Card
        look={CARD_LOOK.TINT}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.NONE}
        className="draft-fork-chip"
        {...marks}
      >
        {glyph}
        {children}
        <span className="draft-fork-drop">
          <Tooltip label={drop}>
            <IconButton icon={<XIcon />} label={drop} onClick={onDrop} />
          </Tooltip>
        </span>
      </Card>
    </div>
  );
}

export function ForkChip({
  fork,
  source,
  cards,
  onDrop,
}: {
  fork: AgentFork;
  source: AgentSummary | undefined;
  cards: TranscriptCards | undefined;
  onDrop: () => void;
}): React.JSX.Element {
  const openPlace = useOpenPlace();
  const { agentId, messageId } = fork;

  const task =
    source === undefined || source.taskId === null ? undefined : { taskId: source.taskId };

  const open =
    openPlace === undefined
      ? undefined
      : () =>
          openPlace(
            messageId === undefined
              ? { kind: LINK_DESTINATION.AGENT, ...task, agentId }
              : { kind: LINK_DESTINATION.MESSAGE, ...task, agentId, messageId },
          );

  const quote = `“${fork.opening}”`;
  const drop = messageId === undefined ? FORK_WORDS.DROP_CONTINUE : FORK_WORDS.DROP;

  return (
    <DraftStarterCard
      glyph={
        messageId === undefined ? (
          <ArrowRightIcon className="draft-fork-glyph" aria-hidden="true" />
        ) : (
          <SplitIcon className="draft-fork-glyph" aria-hidden="true" />
        )
      }
      marks={{ "data-fork-chip": "", "data-continue": messageId === undefined ? "" : undefined }}
      drop={drop}
      onDrop={onDrop}
    >
      <span className="draft-fork-lead">
        {messageId === undefined ? FORK_WORDS.CONTINUE_OF : FORK_WORDS.OF}
      </span>
      {agentChip(agentId, source, cards, open === undefined ? undefined : () => open())}
      {messageId === undefined ? null : (
        <>
          <span>{FORK_WORDS.AT}</span>
          {open === undefined ? (
            <OneLine end={ONE_LINE_END.ELLIPSIS} className="draft-fork-quote">
              {quote}
            </OneLine>
          ) : (
            <OneLine
              end={ONE_LINE_END.ELLIPSIS}
              hint={(line) => <Tooltip label={FORK_WORDS.OPEN_SOURCE}>{line}</Tooltip>}
              className="draft-fork-quote"
            >
              <TextButton onClick={open}>{quote}</TextButton>
            </OneLine>
          )}
        </>
      )}
    </DraftStarterCard>
  );
}

export function SuggestionChip({
  suggestion,
  source,
  cards,
  onDrop,
}: {
  suggestion: DraftSuggestion;
  source: AgentSummary | undefined;
  cards: TranscriptCards | undefined;
  onDrop: () => void;
}): React.JSX.Element {
  const openPlace = useOpenPlace();
  const { agentId } = suggestion;

  const task =
    source === undefined || source.taskId === null ? undefined : { taskId: source.taskId };

  const open =
    openPlace === undefined
      ? undefined
      : () => openPlace({ kind: LINK_DESTINATION.AGENT, ...task, agentId });

  return (
    <DraftStarterCard marks={{ "data-suggestion-chip": "" }} drop={DROP_SUGGESTION} onDrop={onDrop}>
      <span className="draft-fork-lead">{SUGGESTION_LEAD}</span>
      <span className="inline-flex items-center">
        {agentChip(agentId, source, cards, open)}
        <span aria-hidden="true">:</span>
      </span>
      <OneLine end={ONE_LINE_END.ELLIPSIS} className="draft-fork-quote">
        {`“${suggestion.label}”`}
      </OneLine>
    </DraftStarterCard>
  );
}
