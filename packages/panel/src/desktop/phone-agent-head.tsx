import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_BOUNDS,
  AGENT_KIND,
  type AgentStatus,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { agentGlyphState } from "@repo/features/glyph-state";
import type { NumberedAddress } from "@repo/features/link-grammar";
import { providerOf } from "@repo/features/model-label";
import { pullRequestMarkLabel } from "@repo/features/pull-request-model";
import type { TaskStatus } from "@repo/features/task-wire";
import { selectAgentPinned } from "@repo/host/app-state-reads";
import {
  type DrawnMenu,
  dropBelowStart,
  IconButton,
  MENU_DETAIL,
  moreLabel,
  TOOLBAR_CORNERS,
  useMenu,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { pullRequestLabelOf, TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useMemo } from "react";
import { useAgentOwner } from "../tasks/agent-box.js";
import { usageMenuPanel } from "../tasks/agent-context.js";
import { usePortsMenuEntry } from "../tasks/agent-forward.js";
import { agentName, choiceLabel, openableWorkers } from "../tasks/agent-model.js";
import { usePullRequestPress } from "../tasks/agent-published.js";
import { PullRequestMark } from "../tasks/pull-request-mark.js";
import { runSubmenu, useRunActions } from "../tasks/run-actions-button.js";
import { TAB_KIND, tabLook } from "../tasks/tab-look.js";
import { type AgentThreads, threadsLine } from "../tasks/threads-dock.js";
import { useAgentPullRequest, useDockedPullRequests } from "../tasks/use-agent-pull-request.js";
import { useAgentTranscript } from "../tasks/use-agent-transcript.js";
import {
  type AgentsControl,
  type AgentsSource,
  useTaskAgent,
  useTaskAgentsFor,
} from "../tasks/use-agents.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import { useAgentPinWrite } from "../tasks/use-pin-writes.js";
import { useAppStateSlice } from "../use-app-state.js";
import { ActionMenu, type MenuEntry } from "./action-menu.js";
import {
  type AgentActions,
  type AgentTerminalDoors,
  agentSurfaceEntries,
  agentTitleMenuGroups,
  managerTitleMenuGroups,
  pinEntries,
  useAgentActions,
} from "./agent-actions.js";
import { AGENT_THING, PHONE_PLACE } from "./agent-page-frame.js";
import { PhoneBack, PhoneHead, phoneFindGroups, type TaskHeadBack } from "./phone-head.js";

export const DETAILS = "Details";

const TASK = "Task";

const SECTION = {
  PULL_REQUESTS: "Pull requests",
  SUB_AGENTS: "Sub-agents",
} as const;

export function inboxEntry(
  waiting: number,
  onSelect: () => void,
  quiet?: string | undefined,
): MenuEntry {
  return {
    label: TAB_WORDS.INBOX,
    icon: <GLYPH.INBOX />,
    detail: waiting === 0 ? quiet : `${waiting} waiting`,
    onSelect,
  };
}

function useDrawnTranscript(agentId: string) {
  return useAgentTranscript({
    transcript: useMemo(() => ({ kind: TRANSCRIPT_KIND.AGENT, agentId }), [agentId]),
    shown: true,
  });
}

export function AgentTitleMenu({
  agent,
  agents,
  actions,
  menu,
  onClose,
}: {
  agent: AgentSummary;
  agents: AgentsControl;
  actions: AgentActions;
  menu: DrawnMenu;
  onClose: (returnFocus: boolean) => void;
}): React.JSX.Element {
  const { doors, subject } = actions;
  const { id, model, runtime, brief } = agent;
  const manager = agent.kind === AGENT_KIND.MANAGER;
  const selectPinned = useMemo(() => selectAgentPinned(id), [id]);
  const pinned = useAppStateSlice(selectPinned) === true;
  const onPin = useAgentPinWrite();
  const owner = useAgentOwner(agent, agents.me);
  const { context, usage, payer, payerSubscriptionId } = useDrawnTranscript(id);
  const spender = { provider: providerOf(model), runtime, manager };
  const titleGroups = manager ? managerTitleMenuGroups : agentTitleMenuGroups;

  return (
    <ActionMenu
      label={moreLabel(AGENT_THING)}
      menu={menu}
      groups={titleGroups(doors, {
        subject,
        pin: pinEntries(agent, pinned, onPin, subject),
        usage:
          context === undefined
            ? undefined
            : usageMenuPanel(context, brief, { usage, payer, payerSubscriptionId, spender, owner }),
      })}
      onClose={onClose}
    />
  );
}

interface AgentDetailsDoors {
  readonly agent: AgentSummary;
  readonly agents: AgentsControl;
  readonly actions: AgentActions;
  readonly task?: { readonly status: TaskStatus | undefined; readonly onOpen: () => void };
  readonly threads: AgentThreads | undefined;
  readonly onOpenPullRequest: (pullRequest: NumberedAddress) => void;
  readonly onOpenWorker?: (callId: string, task: string, status: AgentStatus) => void;
}

export function AgentDetails({
  shown,
  ...doors
}: AgentDetailsDoors & { shown: boolean }): React.JSX.Element {
  const { agent, agents } = doors;
  const menu = useMenu(shown);
  const own = agents.me !== undefined && agent.startedBy?.userId === agents.me;
  const ports = usePortsMenuEntry(agent, own);

  return (
    <>
      <IconButton icon={<GLYPH.DETAILS />} label={DETAILS} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <AgentDetailsMenu {...doors} ports={ports} menu={menu.drawn} onClose={menu.close} />
      )}
    </>
  );
}

function AgentDetailsMenu({
  agent,
  agents,
  actions,
  task,
  threads,
  ports,
  onOpenPullRequest,
  onOpenWorker,
  menu,
  onClose,
}: AgentDetailsDoors & {
  ports: MenuEntry | undefined;
  menu: DrawnMenu;
  onClose: (returnFocus: boolean) => void;
}): React.JSX.Element {
  const { id, model, effort } = agent;
  const models = agents.models ?? [];
  const links = usePlainLinkNames();
  const { messages, subagents } = useDrawnTranscript(id);
  const known = agents.pullRequests.get(id);
  const { published } = useAgentPullRequest({ agentId: id, shown: true, known });
  const pullRequests = useDockedPullRequests(published, id, agent.taskId);
  const pressPullRequest = usePullRequestPress(onOpenPullRequest);

  const inbox = threads === undefined ? undefined : threadsLine(threads);

  const places: MenuEntry[] = [
    ...(threads === undefined || inbox === undefined
      ? []
      : [inboxEntry(inbox.waiting, () => threads.onOpen(inbox.opens), inbox.words)]),
    ...(task === undefined
      ? []
      : [
          {
            label: TASK,
            icon: tabLook({ kind: TAB_KIND.PLAN, name: TASK, status: task.status }).icon,
            onSelect: task.onOpen,
          },
        ]),
  ];

  const surfaces: MenuEntry[] = [
    ...(ports === undefined ? [] : [ports]),
    ...agentSurfaceEntries(actions.doors, actions.subject),
  ];

  const opened: MenuEntry[] = pullRequests.map(({ pullRequest }) => ({
    key: pullRequest.url,
    section: SECTION.PULL_REQUESTS,
    label: pullRequestLabelOf(pullRequest),
    replayMasked: true,
    icon: <PullRequestMark pullRequest={pullRequest} />,
    detail: pullRequestMarkLabel(pullRequest),
    detailPlace: MENU_DETAIL.UNDER,
    onSelect: () => pressPullRequest(pullRequest.url),
  }));

  const workers: MenuEntry[] =
    onOpenWorker === undefined
      ? []
      : openableWorkers(messages, subagents, { model, effort }, links).map(
          ({ callId, job, task: asked, choice, status }) => ({
            key: callId,
            section: SECTION.SUB_AGENTS,
            label: job,
            replayMasked: true,
            icon: tabLook({
              kind: TAB_KIND.SUBAGENT,
              name: job,
              model: choice?.model,
              state: agentGlyphState(status),
            }).icon,
            detail: choice === undefined ? undefined : choiceLabel(choice, models),
            detailPlace: MENU_DETAIL.UNDER,
            onSelect: () => onOpenWorker(callId, asked, status),
          }),
        );

  return (
    <ActionMenu
      label={DETAILS}
      menu={menu}
      groups={[places, surfaces, ...phoneFindGroups(), opened, workers].filter(
        (group) => group.length > 0,
      )}
      onClose={onClose}
    />
  );
}

interface TaskAgentHeadDoors {
  readonly back: TaskHeadBack;
  readonly shown: boolean;
  readonly task: NonNullable<AgentDetailsDoors["task"]>;
  readonly threads: AgentThreads | undefined;
  readonly terminals: AgentTerminalDoors;
  readonly onOpenBrowser: (agentId: string) => void;
  readonly onOpenPullRequest: (pullRequest: NumberedAddress) => void;
  readonly onOpenWorker: (
    agentId: string,
    callId: string,
    task: string,
    status: AgentStatus,
  ) => void;
  readonly onDeleted: () => void;
}

export function TaskAgentHead({
  agentId,
  agents: source,
  unlisted,
  ...doors
}: TaskAgentHeadDoors & {
  agentId: string;
  agents: AgentsSource;
  unlisted: React.JSX.Element;
}): React.JSX.Element {
  const agents = useTaskAgentsFor(source, agentId);
  const agent = useTaskAgent(source, agentId);

  return agent === undefined ? (
    unlisted
  ) : (
    <ListedTaskAgentHead {...doors} agent={agent} agents={agents} />
  );
}

function ListedTaskAgentHead({
  agent,
  agents,
  back,
  shown,
  task,
  threads,
  terminals,
  onOpenBrowser,
  onOpenPullRequest,
  onOpenWorker,
  onDeleted,
}: TaskAgentHeadDoors & { agent: AgentSummary; agents: AgentsControl }): React.JSX.Element {
  const label = agentName(agent, agents.models);
  const menu = useMenu(shown);
  const { onShowShell } = terminals;
  const runAgent = agent.archivedAt === undefined ? agent : undefined;

  const run = useRunActions(
    runAgent,
    shown,
    runAgent === undefined || onShowShell === undefined
      ? undefined
      : (terminal) => onShowShell(runAgent.id, terminal),
  );

  const actions = useAgentActions(agent, agents, {
    label,
    shown,
    terminals,
    onOpenBrowser,
    run: runSubmenu(run),
    onDeleted,
  });

  const { rename } = actions;

  return (
    <>
      <PhoneHead
        place={PHONE_PLACE}
        start={<PhoneBack back={back} />}
        title={rename.editing ? (rename.asked ?? label) : label}
        titleReplayMasked
        titleEdit={
          rename.editing
            ? {
                label: "Agent name",
                maxLength: AGENT_BOUNDS.MAX_TITLE_CHARS,
                onEnd: (end) => rename.end(end.value),
              }
            : undefined
        }
        titleStart={
          rename.editing ? undefined : tabLook({ kind: TAB_KIND.AGENT, name: label, agent }).icon
        }
        titleTrigger={menu.trigger(dropBelowStart)}
        end={
          <AgentDetails
            agent={agent}
            agents={agents}
            actions={actions}
            shown={shown}
            task={task}
            threads={threads}
            onOpenPullRequest={onOpenPullRequest}
            onOpenWorker={(callId, asked, status) => onOpenWorker(agent.id, callId, asked, status)}
          />
        }
        corners={TOOLBAR_CORNERS.FIT}
      />
      {menu.drawn === undefined ? null : (
        <AgentTitleMenu
          agent={agent}
          agents={agents}
          actions={actions}
          menu={menu.drawn}
          onClose={menu.close}
        />
      )}
      {actions.dialog}
    </>
  );
}
