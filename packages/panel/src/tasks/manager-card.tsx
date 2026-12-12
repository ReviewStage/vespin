import { inboxRowOf } from "@repo/features/inbox-digest";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import {
  MANAGER_CARD_WORDS,
  type ManagerCardCount,
  managerCardCounts,
  managerWorkingByDelegation,
} from "@repo/features/manager-overview-model";
import type { CatalogModel } from "@repo/features/models-wire";
import { heldValue } from "@repo/host/held-read";
import { HoverCard, HoverCardFigures, HoverCardRule, useMinute } from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE } from "@repo/ui/actor-model";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useMemberDirectory } from "../member-directory.js";
import { useTaskListCollections } from "../task-list-collections.js";
import type { AgentSubject } from "./agent-ref.js";
import { AgentCardHead, CARD_CORNER, type CardCorner, StartedBy } from "./agent-tab-card.js";
import { useMentionedReader } from "./mentioned-place.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

function managerCorner(corner: CardCorner, delegated: boolean): CardCorner {
  if (delegated) return { kind: CARD_CORNER.WORKING, startedAt: undefined };

  return corner.kind === CARD_CORNER.ENDED && corner.state === undefined
    ? { ...corner, state: MANAGER_CARD_WORDS.IDLE }
    : corner;
}

function useWaitingOnReader(agentId: string, readerId: string | undefined): number {
  const now = useMinute();
  const items = heldValue(useInboxItems(INBOX_ITEMS_REACH.ATTENTION))?.agents?.[agentId];

  return (items ?? []).filter((item) => waitsOnReaderNow(inboxRowOf(item), readerId, now)).length;
}

function useManagerCounts(agentId: string, waiting: number): readonly ManagerCardCount[] {
  const { agents, agentPullRequests } = useTaskListCollections();

  const { data: started } = useLiveQuery((q) =>
    q
      .from({ agent: agents })
      .where(({ agent }) => eq(agent.startedByAgentId, agentId))
      .select(({ agent }) => ({
        id: agent.id,
        status: agent.status,
        startedByAgentId: agent.startedByAgentId,
        archivedAt: agent.archivedAt,
      })),
  );

  const { data: opened } = useLiveQuery((q) =>
    q
      .from({ listed: agentPullRequests })
      .select(({ listed }) => ({ agentId: listed.agentId, state: listed.pullRequest.state })),
  );

  return managerCardCounts({
    managerId: agentId,
    agents: started ?? [],
    pullRequests: opened ?? [],
    waiting,
  });
}

export function ManagerCard({
  subject,
  agentId,
  models,
}: {
  subject: AgentSubject;
  agentId: string;
  models: readonly CatalogModel[];
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const reading = subject.read();
  const waiting = useWaitingOnReader(agentId, useMentionedReader() ?? directory.readerId);
  const counts = useManagerCounts(agentId, waiting);

  const delegated =
    subject.agent?.archivedAt === undefined &&
    managerWorkingByDelegation(subject.agent?.status, counts);

  const tile = reading.tile ?? subject.tile;

  const shared = directory.members !== undefined && directory.members.length > 1;
  const startedBy = reading.startedBy ?? (shared ? subject.agent?.startedBy : undefined);

  return (
    <HoverCard data-agent-card="" data-manager-card="">
      <AgentCardHead
        name={subject.name}
        models={models}
        tile={
          delegated && tile.kind === ACTOR_KIND.AGENT
            ? { ...tile, state: ACTOR_STATE.WORKING }
            : tile
        }
        choice={reading.choice}
        corner={managerCorner(reading.corner, delegated)}
      />
      <StartedBy
        by={startedBy}
        agentId={reading.startedByAgentId}
        automationId={reading.automationId}
        automationName={reading.automationName}
        at={reading.startedAt}
        models={models}
      />
      {counts.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardFigures
            label={MANAGER_CARD_WORDS.LABEL}
            figures={counts.map(({ label, count }) => ({ label, figure: count }))}
          />
        </>
      )}
    </HoverCard>
  );
}
