import type { AgentSummary } from "@repo/features/agent-wire";
import {
  GROUP_HEADING,
  GROUP_SURFACE,
  GroupHeader,
  LIST_DENSITY,
  List,
  ListRow,
  NOTE_LINE_LOOK,
  NoteLine,
  PopoverIconButton,
  RowHint,
  RowHintOptions,
  SCROLL_SIZE,
  ScrollArea,
  SEARCH_FIELD_LOOK,
  SearchField,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useRef, useState } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { useMemberDirectory } from "../member-directory.js";
import { agentName } from "../tasks/agent-model.js";
import {
  type AgentsControl,
  type AgentsSource,
  agentIdsOf,
  useTaskAgents,
} from "../tasks/use-agents.js";
import type { MainTabsControl } from "../tasks/use-main-tabs.js";
import { rowMenu } from "./action-menu.js";
import { agentMenuGroups, rowDoors, useAgentActions } from "./agent-actions.js";
import { SUMMARY_GLYPH } from "./agent-archive.js";
import { agentEntries } from "./agent-entries.js";
import type { AddEntry, HeldTranscripts } from "./strip-tabs.js";

const HISTORY_LABEL = "Agent history";

const SEARCH_LABEL = "Search agents";

const NO_MATCH = "No agents match";

const HISTORY_GROUP = { CLOSED: "Closed", ARCHIVED: "Archived" } as const;

const ROW_THING = { AGENT: "Agent", ARCHIVED: "Archived agent" } as const;

function matches(agent: AgentSummary, models: AgentsControl["models"], query: string): boolean {
  const asked = query.trim().toLowerCase();

  return asked === "" || agentName(agent, models).toLowerCase().includes(asked);
}

function HistoryAgentRow({
  entry,
  agent,
  agents,
  shown,
  onPick,
}: {
  entry: AddEntry;
  agent: AgentSummary;
  agents: AgentsControl;
  shown: boolean;
  onPick: () => void;
}) {
  const { row, endMark, card } = entry;

  const actions = useAgentActions(agent, agents, {
    label: row.label,
    shown,
    terminals: { onOpenTerminal: undefined },
  });

  const archived = agent.archivedAt !== undefined;
  const thing = archived ? ROW_THING.ARCHIVED : ROW_THING.AGENT;
  const coarse = useCoarsePointer();

  return (
    <>
      <RowHintOptions card={card}>
        <ListRow
          leading={<span className={SUMMARY_GLYPH}>{row.icon}</span>}
          title={row.label}
          titleReplayMasked
          meta={endMark}
          muted={archived}
          hint={card === undefined ? undefined : { Hint: RowHint, label: row.label }}
          onPress={onPick}
          menu={rowMenu(
            thing,
            agentMenuGroups({ ...rowDoors(actions.doors), onRename: undefined }),
            shown,
            true,
          )}
          more={!coarse}
        />
      </RowHintOptions>
      {actions.dialog}
    </>
  );
}

type HistoryAgentsResult = { closed: readonly AgentSummary[]; archived: readonly AgentSummary[] };

function historyAgents(
  main: Pick<MainTabsControl, "openAgents">,
  agents: Pick<AgentsControl, "agents" | "archived" | "models">,
  query = "",
): HistoryAgentsResult {
  const open = main.openAgents ?? [];
  const listed = (each: AgentSummary) => matches(each, agents.models, query);
  const inHistory = (each: AgentSummary) => !open.includes(each.id) && listed(each);
  const closed = (agents.agents ?? []).filter(inHistory);
  const archived = (agents.archived ?? []).filter(inHistory);

  return { closed: closed.toReversed(), archived: archived.toReversed() };
}

function HistoryPanel({
  main,
  agents: source,
  held,
  shown,
  search,
  onOpenAgent,
  onPicked,
}: {
  main: MainTabsControl;
  agents: AgentsSource;
  held: HeldTranscripts;
  shown: boolean;
  search: React.RefObject<HTMLInputElement | null>;
  onOpenAgent: (agentId: string) => void;
  onPicked: () => void;
}): React.JSX.Element {
  const agents = useTaskAgents(source);
  const [query, setQuery] = useState("");
  const { closed, archived } = historyAgents(main, agents, query);
  const directory = useMemberDirectory();
  const entries = agentEntries(main, agents, directory, held, closed);
  const archivedEntries = agentEntries(main, agents, directory, held, archived);

  const open = (agentId: string) => {
    onPicked();
    onOpenAgent(agentId);
  };

  const rowOf = ({ agent, ...entry }: AddEntry) =>
    agent === undefined ? null : (
      <HistoryAgentRow
        key={entry.row.id}
        entry={entry}
        agent={agent}
        agents={agents}
        shown={shown}
        onPick={() => open(agent.id)}
      />
    );

  return (
    <div className="agent-history flex min-h-0 w-popover-narrow flex-col">
      <ReplayUnmask>
        <SearchField
          ref={search}
          look={SEARCH_FIELD_LOOK.MENU}
          label={SEARCH_LABEL}
          placeholder={SEARCH_LABEL}
          value={query}
          onChange={setQuery}
          onClear={() => setQuery("")}
        />
      </ReplayUnmask>
      <ScrollArea size={SCROLL_SIZE.CONTENT}>
        <div className="agent-history-groups flex flex-col gap-list-gap p-menu-inset">
          {entries.length === 0 && archived.length === 0 ? (
            <ReplayUnmask>
              <NoteLine look={NOTE_LINE_LOOK.LIST}>{NO_MATCH}</NoteLine>
            </ReplayUnmask>
          ) : null}
          {entries.length === 0 ? null : (
            <ReplayUnmask>
              <GroupHeader
                heading={GROUP_HEADING.NONE}
                surface={GROUP_SURFACE.NARROW}
                label={HISTORY_GROUP.CLOSED}
              >
                <List label={HISTORY_GROUP.CLOSED} density={LIST_DENSITY.DENSE}>
                  {entries.map((entry) => rowOf(entry))}
                </List>
              </GroupHeader>
            </ReplayUnmask>
          )}
          {archivedEntries.length === 0 ? null : (
            <ReplayUnmask>
              <GroupHeader
                heading={GROUP_HEADING.NONE}
                surface={GROUP_SURFACE.NARROW}
                label={HISTORY_GROUP.ARCHIVED}
              >
                <List label={HISTORY_GROUP.ARCHIVED} density={LIST_DENSITY.DENSE}>
                  {archivedEntries.map((entry) => rowOf(entry))}
                </List>
              </GroupHeader>
            </ReplayUnmask>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

export function AgentHistory({
  main,
  agents,
  held,
  shown,
  onOpenAgent,
}: {
  main: MainTabsControl;
  agents: AgentsSource;
  held: HeldTranscripts;
  shown: boolean;
  onOpenAgent: (agentId: string) => void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const search = useRef<HTMLInputElement | null>(null);
  const ids = agentIdsOf(agents);
  const inHistory = (agentId: string) => main.openAgents?.includes(agentId) !== true;
  const closed = ids.standing?.filter(inHistory) ?? [];
  const archived = ids.archived?.filter(inHistory) ?? [];

  if (closed.length === 0 && archived.length === 0) {
    if (open) setOpen(false);

    return null;
  }

  const standing = open && shown;

  return (
    <ReplayUnmask>
      <PopoverIconButton
        icon={<GLYPH.HISTORY />}
        label={HISTORY_LABEL}
        title={HISTORY_LABEL}
        hint={HISTORY_LABEL}
        open={standing}
        onOpenChange={(next) => setOpen(next)}
        initialFocus={search}
      >
        <HistoryPanel
          main={main}
          agents={agents}
          held={held}
          shown={standing}
          search={search}
          onOpenAgent={onOpenAgent}
          onPicked={() => setOpen(false)}
        />
      </PopoverIconButton>
    </ReplayUnmask>
  );
}
