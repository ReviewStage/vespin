import { teammateRef } from "@repo/features/agent-starter";
import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_KIND,
  AGENT_SOURCE,
  type AgentStatus,
  type AgentSummary,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { agentStateWords } from "@repo/features/glyph-state";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import { agentMovedAt } from "@repo/features/task-agents-model";
import { agentTranscript } from "@repo/features/transcript-copy";
import {
  HoverCard,
  HoverCardHead,
  HoverCardSkeleton,
  INLINE_REF_LOOK,
  InlineRef,
  Tooltip,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "@repo/ui/actor-model";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import type { HeldTranscripts } from "../desktop/strip-tabs.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { agentActor, agentActorState, agentName, archivedByReading } from "./agent-model.js";
import {
  AgentTabCard,
  type CardFoot,
  type CardReading,
  cardCorner,
  heldLatest,
  lastFinished,
} from "./agent-tab-card.js";
import { ManagerCard } from "./manager-card.js";
import { MentionedAgentCard } from "./mentioned-agent-card.js";
import type { AgentsControl } from "./use-agents.js";
import { useOpenPlace } from "./use-open-link.js";

const ARCHIVED_WORDS = "Archived";

const UNLISTED_WORDS = "Not found";

export const NOTHING_HELD: HeldTranscripts = { agents: new Map(), workers: new Map() };

export interface AgentSubject {
  readonly name: string;
  readonly tile: Actor;
  readonly read: () => CardReading;
  readonly agent?: AgentSummary | undefined;
}

export function agentCardReading(
  agent: AgentSummary,
  label: string,
  held: HeldTranscripts,
  chosen: boolean,
  agents: Pick<AgentsControl, "me" | "pullRequests">,
): () => CardReading {
  return () => {
    const { archivedAt } = agent;
    const writing = archivedAt === undefined && agentAtWork(agent.status);
    const now = { writing, runStartedAt: agent.runStartedAt };
    const messages = heldLatest(held.agents.get(agent.id), now, chosen);
    const movedAt = archivedAt ?? lastFinished(messages) ?? agent.runStartedAt ?? agent.createdAt;

    return {
      corner: cardCorner({
        writing,
        startedAt: agent.runStartedAt,
        movedAt,
        state: archivedAt === undefined ? agentStateWords(agent.status) : ARCHIVED_WORDS,
      }),
      choice: { model: agent.model, effort: agent.effort },
      transcript:
        messages &&
        agentTranscript({
          title: label,
          messages,
          brief: agent.brief,
        }),
      startedBy: teammateRef(agent.startedBy, agents.me),
      startedByAgentId: agent.startedByAgentId,
      automationId: agent.automationId,
      automationName: agent.automationName,
      startedAt: agent.createdAt,
      tile: agentActor(agent, label),
      pullRequest: agents.pullRequests.get(agent.id),
      archivedBy:
        archivedAt === undefined || agent.archivedBy === undefined
          ? undefined
          : archivedByReading(agent.archivedBy, agents.me),
      fromSlack: agent.source?.kind === AGENT_SOURCE.SLACK,
      place: agent,
    };
  };
}

export function lineSubject(
  line: ListedAgent,
  models: readonly CatalogModel[] | undefined,
  readerId: string | undefined,
): AgentSubject {
  const writing = agentAtWork(line.status);
  const name = agentName(line, models);
  const at = agentMovedAt(line);

  const reading: CardReading = {
    corner: cardCorner({
      writing,
      startedAt: writing ? at : undefined,
      movedAt: writing ? undefined : at,
      state: agentStateWords(line.status),
    }),
    choice: { model: line.model, effort: line.effort },
    transcript: undefined,
    startedBy: teammateRef(line.startedBy, readerId),
    startedByAgentId: line.startedByAgentId,
    automationId: line.automationId,
    automationName: line.automationName,
    tile: agentActor(line, name),
    fromSlack: line.source?.kind === AGENT_SOURCE.SLACK,
    place: line,
  };

  return { name, tile: agentActor(line, name), read: () => reading };
}

export function listedRowSubject(
  agent: AgentSummary,
  at: number,
  agents: Pick<AgentsControl, "models" | "me" | "pullRequests">,
): AgentSubject {
  const name = agentName(agent, agents.models);
  const base = agentCardReading(agent, name, NOTHING_HELD, false, agents);
  const writing = agentAtWork(agent.status);

  const read = (): CardReading => ({
    ...base(),
    corner: cardCorner({
      writing,
      startedAt: agent.runStartedAt,
      movedAt: writing ? undefined : at,
      state: agentStateWords(agent.status),
    }),
  });

  return { name, tile: agentActor(agent, name), agent, read };
}

export interface AgentLine {
  readonly title: string | null;
  readonly model: string;
  readonly automationName?: string | undefined;
  readonly status?: AgentStatus | undefined;
}

export function agentSubject(
  agents: Pick<AgentsControl, "agents" | "archived" | "models" | "me" | "pullRequests">,
  agentId: string,
  held: HeldTranscripts,
  chosen: boolean,
  line?: AgentLine | undefined,
): AgentSubject {
  const agent =
    agents.agents?.find((each) => each.id === agentId) ??
    agents.archived?.find((each) => each.id === agentId);

  if (agent !== undefined) {
    const name = agentName(agent, agents.models);
    const tile = agentActor(agent, name);

    return { name, tile, agent, read: agentCardReading(agent, name, held, chosen, agents) };
  }

  const reading: CardReading = {
    corner: cardCorner({
      writing: false,
      startedAt: undefined,
      movedAt: undefined,
      state: agents.agents === undefined || line !== undefined ? undefined : UNLISTED_WORDS,
    }),
    choice: undefined,
    transcript: undefined,
  };

  const name = line === undefined ? TAB_WORDS.AGENT : agentName(line, agents.models);

  const tile: Actor =
    line === undefined
      ? { kind: ACTOR_KIND.AGENT, name, provider: undefined, state: ACTOR_STATE.REST }
      : agentActor(line, name);

  return { name, tile, read: () => reading };
}

export function AgentCard({
  subject,
  models,
  foot,
}: {
  subject: AgentSubject;
  models: readonly CatalogModel[] | undefined;
  foot?: CardFoot | undefined;
}): React.JSX.Element {
  const { agent } = subject;

  if (agent?.kind === AGENT_KIND.MANAGER) {
    return <ManagerCard subject={subject} agentId={agent.id} models={models ?? []} />;
  }

  return <AgentTabCard name={subject.name} models={models ?? []} read={subject.read} foot={foot} />;
}

export function AgentRef({
  subject,
  models,
  onOpen,
  glyph,
  label,
}: {
  subject: AgentSubject;
  models: readonly CatalogModel[] | undefined;
  onOpen: (() => void) | undefined;
  glyph: React.ReactNode;
  label: string;
}): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.LINK}
      glyph={glyph}
      label={label}
      onPress={onOpen === undefined ? undefined : () => onOpen()}
      hintLabel={subject.name}
      card={<AgentCard subject={subject} models={models} />}
      data-agent-ref=""
    />
  );
}

export function AgentMarkRef({
  subject,
  models,
}: {
  subject: AgentSubject;
  models: readonly CatalogModel[] | undefined;
}): React.JSX.Element {
  return (
    <Tooltip label={subject.name} card={<AgentCard subject={subject} models={models} />}>
      <span className="flex" data-agent-ref="">
        <ActorMark actor={subject.tile} />
      </span>
    </Tooltip>
  );
}

export function AgentActorRef({
  subject,
  models,
  onOpen,
  nameOnly = false,
}: {
  subject: AgentSubject;
  models: readonly CatalogModel[] | undefined;
  onOpen: (() => void) | undefined;
  nameOnly?: boolean;
}): React.JSX.Element {
  return (
    <ActorRef
      actor={subject.tile}
      card={<AgentCard subject={subject} models={models} />}
      onOpen={onOpen}
      nameOnly={nameOnly}
    />
  );
}

export function AgentHoverCard({
  actor,
  agentId,
}: {
  actor: Extract<Actor, { kind: typeof ACTOR_KIND.AGENT }>;
  agentId: string;
}): React.ReactNode {
  const mark = <ActorMark actor={actor} size={ACTOR_SIZE.CARD} />;

  const fallback = (
    <HoverCard data-agent-card="">
      <HoverCardHead mark={mark} name={actor.name} />
    </HoverCard>
  );

  return (
    <MentionedAgentCard
      agentId={agentId}
      reading={<HoverCardSkeleton mark={mark} name={actor.name} sub data-agent-card="" />}
      fallback={fallback}
    />
  );
}

export function SendingAgent({
  actor,
  agentId,
  nameOnly = false,
}: {
  actor: Extract<Actor, { kind: typeof ACTOR_KIND.AGENT }>;
  agentId: string;
  nameOnly?: boolean;
}): React.JSX.Element {
  const openPlace = useOpenPlace();
  const listed = useTaskListRow(useTaskListCollections().agents, agentId);
  const { taskId } = actor;

  const worn =
    listed?.face === undefined
      ? actor
      : { ...actor, face: listed.face, state: agentActorState(listed.status) };

  const card = <AgentHoverCard actor={worn} agentId={agentId} />;

  const open =
    openPlace === undefined
      ? undefined
      : () =>
          openPlace({
            kind: LINK_DESTINATION.AGENT,
            ...(taskId === undefined ? undefined : { taskId: taskId }),
            agentId,
          });

  return <ActorRef actor={worn} card={card} onOpen={open} nameOnly={nameOnly} />;
}
