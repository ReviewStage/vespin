import { inboxRowOf } from "@repo/features/inbox-digest";
import { waitsOnReaderNow } from "@repo/features/inbox-list-model";
import { MANAGER_CARD_WORDS, managerCardCounts } from "@repo/features/manager-overview-model";
import type { CatalogModel } from "@repo/features/models-wire";
import { heldValue } from "@repo/host/held-read";
import {
  HoverCard,
  type HoverCardFigure,
  HoverCardFigures,
  HoverCardRule,
  useMinute,
} from "@repo/ui";
import { eq, useLiveQuery } from "@tanstack/react-db";
import { useMemberDirectory } from "../member-directory.js";
import { useTaskListCollections } from "../task-list-collections.js";
import type { AgentSubject } from "./agent-ref.js";
import { AgentCardHead, CARD_CORNER, type CardCorner, StartedBy } from "./agent-tab-card.js";
import { useMentionedReader } from "./mentioned-place.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

function managerCorner(corner: CardCorner): CardCorner {
  return corner.kind === CARD_CORNER.ENDED && corner.state === undefined
    ? { ...corner, state: MANAGER_CARD_WORDS.IDLE }
    : corner;
}

function useWaitingOnReader(agentId: string, readerId: string | undefined): number {
  const now = useMinute();
  const items = heldValue(useInboxItems(INBOX_ITEMS_REACH.ATTENTION))?.agents?.[agentId];

  return (items ?? []).filter((item) => waitsOnReaderNow(inboxRowOf(item), readerId, now)).length;
}

function useManagerCounts(agentId: string, waiting: number): readonly HoverCardFigure[] {
  const { agents, agentPullRequests } = useTaskListCollections();

  const { data: started } = useLiveQuery((q) =>
    q
      .from({ agent: agents })
      .where(({ agent }) => eq(agent.startedByAgentId, agentId))
      .select(({ agent }) => ({
        id: agent.id,
        status: agent.status,
        turn: agent.turn,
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
  }).map(({ label, count }) => ({ label, figure: count }));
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
  const figures = useManagerCounts(agentId, waiting);

  const shared = directory.members !== undefined && directory.members.length > 1;
  const startedBy = reading.startedBy ?? (shared ? subject.agent?.startedBy : undefined);

  return (
    <HoverCard data-agent-card="" data-manager-card="">
      <AgentCardHead
        name={subject.name}
        models={models}
        tile={reading.tile ?? subject.tile}
        choice={reading.choice}
        corner={managerCorner(reading.corner)}
      />
      <StartedBy
        by={startedBy}
        agentId={reading.startedByAgentId}
        automationId={reading.automationId}
        automationName={reading.automationName}
        at={reading.startedAt}
        models={models}
      />
      {figures.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardFigures label={MANAGER_CARD_WORDS.LABEL} figures={figures} />
        </>
      )}
    </HoverCard>
  );
}
