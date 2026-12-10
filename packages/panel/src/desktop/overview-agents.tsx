import type { AgentPullRequest } from "@repo/features/agent-wire";
import { NEEDS_YOU, threadsWaitingWords } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  agentLastMovedAt,
  agentTree,
  inAgentListOrder,
  type StartedAgentsStanding,
} from "@repo/features/task-agents-model";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_SIZE,
  GROUP_ACTIONS,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupAction,
  GroupHeader,
  IconButton,
  LIST_DENSITY,
  List,
  ListRow,
  type ListRowFold,
  type ListRowNest,
  TaskRows,
  Tooltip,
} from "@repo/ui";
import { GLYPH, PlusIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { agentTab, sameTab } from "@repo/ui/tab-strip-model";
import { Schema } from "effect";
import { memo, useMemo, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useSteadyDoors } from "../steady-door.js";
import { AgentCard, agentSubject, NOTHING_HELD } from "../tasks/agent-ref.js";
import {
  type AgentsControl,
  type AgentsSource,
  type ListedAgentPlace,
  placeAgents,
  useListedAgentPlaces,
  useTaskAgentsFor,
} from "../tasks/use-agents.js";
import type { MainTabsControl } from "../tasks/use-main-tabs.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import { keptKey } from "../use-kept.js";
import { useDeviceFold } from "../view-choices.js";
import type { MenuAction } from "./action-menu.js";
import { AGENT_ROW_CELLS, AgentListRow } from "./agent-list-row.js";
import { useAgentsSelection } from "./agents-selection.js";
import { nestsOf } from "./nested-rows.js";
import { type CountNoun, foldedCount } from "./sidebar-fold.js";
import type { HeldTranscripts } from "./strip-tabs.js";
import type { ChosenRows } from "./tasks-selection.js";

interface PlanAgentsPhone {
  readonly onOpenArchived: (agentId: string) => void;
  readonly onOpenInbox: () => void;
}

const AGENTS_LIST = "Agents";

const STARTED_BY = "Agents started by";

const AGENTS_NOUN = { one: "agent", many: "agents" } as const;

const ARCHIVED = { LABEL: "Archived", LIST: "Archived agents" } as const;

const ARCHIVED_NOUN: CountNoun = { one: "archived agent", many: "archived agents" };

const KEPT_UNFOLDED = keptKey("app.taskArchivedUnfolded", Schema.fromJsonString(Schema.Boolean));

function NewAgentAction({ start }: { start: MenuAction }): React.JSX.Element {
  return (
    <GroupAction>
      <Tooltip label={start.detail ?? start.label} command={APP_COMMAND.NEW_TAB}>
        <IconButton
          icon={start.icon ?? <PlusIcon />}
          label={start.label}
          size={BUTTON_SIZE.COMPACT}
          disabled={start.disabled}
          focusableWhenDisabled
          onClick={start.onSelect}
        />
      </Tooltip>
    </GroupAction>
  );
}

interface PlanAgentRowProps {
  agentId: string;
  waits: number;
  held: HeldTranscripts;
  opened: boolean;
  shown: boolean;
  more: boolean;
  chosen: ChosenRows | undefined;
  settled?: boolean | undefined;
  depth?: number | undefined;
  nest?: ListRowNest | undefined;
  fold?: ListRowFold | undefined;
  started?: StartedAgentsStanding | undefined;
  onOpen: (agentId: string) => void;
  onOpenPullRequest: (pullRequest: NumberedAddress) => void;
}

const HeldPlanAgentRow = memo(function HeldPlanAgentRow({
  agents: source,
  agentId,
  waits,
  held,
  opened,
  shown,
  more,
  chosen,
  settled,
  depth,
  nest,
  fold,
  started,
  onOpen,
  onOpenPullRequest,
}: PlanAgentRowProps & { agents: AgentsSource }): React.JSX.Element | null {
  const agents = useTaskAgentsFor(source, agentId);

  const agent =
    agents.agents?.find((each) => each.id === agentId) ??
    agents.archived?.find((each) => each.id === agentId);

  if (agent === undefined) return null;
  const subject = agentSubject(agents, agentId, held, opened);
  const pullRequest = agents.pullRequests.get(agentId);

  return (
    <AgentListRow
      agent={agent}
      agents={agents}
      shown={shown}
      subject={subject}
      at={agentLastMovedAt(agent)}
      card={<AgentCard subject={subject} models={agents.models} />}
      pullRequest={pullRequest}
      waits={waits}
      more={more}
      chosen={chosen}
      settled={settled}
      depth={depth}
      nest={nest}
      fold={fold}
      started={started}
      onPress={() => onOpen(agentId)}
      onOpenPullRequest={() => openListed(pullRequest, onOpenPullRequest)}
    />
  );
});

function PlanAgentRow({
  agents,
  ...rest
}: PlanAgentRowProps & { agents: AgentsSource }): React.JSX.Element {
  return <HeldPlanAgentRow {...useSteadyDoors(rest)} agents={agents} />;
}

function openListed(
  pullRequest: Pick<AgentPullRequest, "url"> | undefined,
  open: (pullRequest: NumberedAddress) => void,
): void {
  const address = pullRequest === undefined ? undefined : pullRequestAddressOf(pullRequest.url);

  if (address !== undefined) open(address);
}

function PlanArchivedAgents({
  agents,
  acts,
  archived,
  shown,
  more,
  onOpen,
  onOpenPullRequest,
}: {
  agents: AgentsSource;
  acts: AgentsControl;
  archived: readonly ListedAgentPlace[];
  shown: boolean;
  more: boolean;
  onOpen: (agentId: string) => void;
  onOpenPullRequest: (pullRequest: NumberedAddress) => void;
}): React.JSX.Element | null {
  const { value: unfolded, choose: setUnfolded } = useDeviceFold(
    VIEW_CHOICE_KEY.ARCHIVED_AGENTS_OPEN,
    KEPT_UNFOLDED,
    false,
    useAppStateSlice(selectFixtureStaged) === true,
  );

  const selection = useAgentsSelection(acts, archived, shown);

  if (archived.length === 0) return null;

  return (
    <div className="overview-agents-archived mt-list-gap">
      <GroupHeader
        heading={GROUP_HEADING.NONE}
        look={GROUP_LOOK.SECTION}
        label={ARCHIVED.LABEL}
        fold={{ open: unfolded, onOpenChange: setUnfolded }}
        count={foldedCount(!unfolded, archived.length, ARCHIVED_NOUN)}
      >
        <TaskRows
          id={selection.regionId}
          label={ARCHIVED.LIST}
          cells={AGENT_ROW_CELLS}
          more={more}
          selection={{ selected: selection.selected, onChange: selection.onChange }}
        >
          {archived.map((agent) => (
            <PlanAgentRow
              key={agent.id}
              agents={agents}
              agentId={agent.id}
              waits={0}
              held={NOTHING_HELD}
              opened={false}
              shown={shown}
              more={more}
              chosen={selection.chosenOf(agent.id)}
              settled
              onOpen={onOpen}
              onOpenPullRequest={onOpenPullRequest}
            />
          ))}
        </TaskRows>
      </GroupHeader>
      {selection.dialog}
    </div>
  );
}

export function OverviewAgents({
  agents: agentsSource,
  held,
  tab,
  folded,
  waiting,
  shown,
  onOpenAgent,
  onOpenPullRequest,
  newAgent,
  phone,
}: {
  agents: AgentsSource;
  held: HeldTranscripts;
  tab: MainTabsControl["tab"];
  folded: boolean;
  waiting: ReadonlyMap<string, readonly InboxItem[]>;
  shown: boolean;
  onOpenAgent: (agentId: string) => void;
  onOpenPullRequest: (pullRequest: NumberedAddress) => void;
  newAgent: MenuAction | undefined;
  phone?: PlanAgentsPhone | undefined;
}): React.JSX.Element | null {
  const places = useListedAgentPlaces(agentsSource);
  const listedPlaces = places.agents ?? [];

  const acts = useMemo(
    () => ("rows" in agentsSource ? placeAgents(agentsSource) : agentsSource),
    [agentsSource],
  );

  const archived = phone === undefined ? 0 : (places.archived?.length ?? 0);
  const empty = places.agents?.length === 0 && newAgent !== undefined;
  const holds = listedPlaces.length > 0 || archived > 0;
  const grouped = holds || empty;
  const listed = new Set(listedPlaces.map((agent) => agent.id));
  let unmarked = 0;

  for (const [agentId, items] of waiting) if (!listed.has(agentId)) unmarked += items.length;
  const inboxRow = phone !== undefined && unmarked > 0 ? phone : undefined;
  const more = !useCoarsePointer();

  const ordered = inAgentListOrder(listedPlaces, (agent) => agent);

  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());

  const tree = agentTree(
    ordered,
    (agent) => agent,
    (agentId) => opened.has(agentId),
  );

  const nests = nestsOf(tree);

  const foldOf = (agent: ListedAgentPlace, open: boolean): ListRowFold => ({
    open,
    label: `${STARTED_BY} ${agent.title ?? AGENTS_NOUN.one}`,
    onOpenChange: (asked) => {
      setOpened((held) => {
        if (asked === held.has(agent.id)) return held;
        const next = new Set(held);

        if (asked) next.add(agent.id);
        else next.delete(agent.id);

        return next;
      });
    },
  });

  const waitsUnder = (agent: ListedAgentPlace, folded: readonly ListedAgentPlace[] | undefined) =>
    [agent, ...(folded ?? [])].reduce(
      (count, each) => count + (waiting.get(each.id)?.length ?? 0),
      0,
    );

  const selection = useAgentsSelection(acts, ordered, shown);

  if (!grouped && inboxRow === undefined) return null;

  return (
    <div className="overview-agents -mx-row-inset mb-block-gap">
      {grouped ? (
        <ReplayUnmask>
          <GroupHeader
            key={holds ? "holds" : "empty"}
            heading={GROUP_HEADING.NONE}
            label={AGENTS_LIST}
            look={GROUP_LOOK.SECTION}
            actions={newAgent === undefined ? undefined : <NewAgentAction start={newAgent} />}
            actionsShown={GROUP_ACTIONS.AT_REST}
            count={
              listedPlaces.length === 0
                ? undefined
                : {
                    value: listedPlaces.length,
                    noun: listedPlaces.length === 1 ? AGENTS_NOUN.one : AGENTS_NOUN.many,
                  }
            }
            fold={holds ? { defaultOpen: !folded } : undefined}
          >
            {listedPlaces.length === 0 ? null : (
              <div className="min-w-0">
                <TaskRows
                  id={selection.regionId}
                  label={AGENTS_LIST}
                  cells={AGENT_ROW_CELLS}
                  more={more}
                  selection={{ selected: selection.selected, onChange: selection.onChange }}
                >
                  {tree.map(({ entry, depth, started, folded }, at) => (
                    <PlanAgentRow
                      key={entry.id}
                      agents={agentsSource}
                      agentId={entry.id}
                      depth={depth}
                      nest={nests[at]}
                      fold={started === undefined ? undefined : foldOf(entry, opened.has(entry.id))}
                      started={started}
                      waits={waitsUnder(entry, folded)}
                      held={held}
                      opened={tab !== undefined && sameTab(agentTab(entry.id), tab)}
                      shown={shown}
                      more={more}
                      chosen={selection.chosenOf(entry.id)}
                      onOpen={onOpenAgent}
                      onOpenPullRequest={onOpenPullRequest}
                    />
                  ))}
                </TaskRows>
              </div>
            )}
            {phone === undefined ? null : (
              <PlanArchivedAgents
                agents={agentsSource}
                acts={acts}
                archived={places.archived ?? []}
                shown={shown}
                more={more}
                onOpen={phone.onOpenArchived}
                onOpenPullRequest={onOpenPullRequest}
              />
            )}
          </GroupHeader>
        </ReplayUnmask>
      ) : null}
      {selection.dialog}
      {inboxRow === undefined ? null : (
        <List label={NEEDS_YOU.LABEL} density={LIST_DENSITY.DENSE}>
          <ListRow
            leading={<GLYPH.INBOX />}
            title={<ReplayUnmask>{threadsWaitingWords(unmarked)}</ReplayUnmask>}
            chevron
            onPress={inboxRow.onOpenInbox}
          />
        </List>
      )}
    </div>
  );
}
