import { turnHeld } from "@repo/features/agent-status";
import type { AgentPullRequest, AgentStatus, AgentTurn } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  agentGlyphState,
  GLYPH_STATE,
  type GlyphState,
  glyphStateWords,
} from "@repo/features/glyph-state";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { PullRequestMarked } from "@repo/features/pull-request-model";
import { agentFailedByFault } from "@repo/features/task-agents-model";
import type { TaskStatus } from "@repo/features/task-wire";
import { TASK_REGION } from "@repo/features/tasks-model";
import { AgentPlaceholderIcon, DocumentIcon, PlusIcon, useFacesShowWork } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { pullRequestLabelOf, TAB_WORDS } from "@repo/ui/tab-strip-model";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { TaskStatusMark } from "../entities/task-marks.js";
import { HarnessMark } from "../harness-mark.js";
import { MANAGER_FACE_SIZE, ManagerFace } from "../manager-face/manager-face.js";
import { StateGlyph, stateEndMark } from "../state-glyph.js";
import type { TaskListRows } from "../task-list-collections.js";
import { providerOf } from "./agent-model.js";
import { fileLook } from "./file-look.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { type RunTabLook, runActionGlyph, runningGlyph } from "./run-action-shells.js";
import { SIDE_PANEL_TAB_KIND } from "./side-panel-tab-kinds.js";
import { type FixedSidePanelTab, SIDE_PANEL_TAB } from "./task-tab-model.js";
import type { TasksControl } from "./use-tasks-tab.js";

export const TAB_KIND = {
  PANEL: "panel",
  PLAN: "plan",
  INBOX: "inbox",
  DRAFT: "draft",
  OVERVIEW: "overview",
  AGENT: "agent",
  SUBAGENT: "subagent",
  CHANGES: "changes",
  TERMINAL: "terminal",
  LOCAL: "local",
  FILE: "file",
  PAGE: "page",
  BROWSER: "browser",
  THREAD: "thread",
} as const;

interface AgentStanding {
  readonly model: string;
  readonly status?: AgentStatus | undefined;
  readonly turn?: AgentTurn | undefined;
  readonly face?: ManagerFaceValue | undefined;
}

export interface PlanStanding {
  readonly name: string;
  readonly status: TaskStatus | undefined;
}

export type TabSubject =
  | {
      readonly kind: typeof TAB_KIND.PANEL;
      readonly tab: FixedSidePanelTab;
      readonly plan?: PlanStanding | undefined;
      readonly thread?: boolean | undefined;
    }
  | ({ readonly kind: typeof TAB_KIND.PLAN } & PlanStanding)
  | { readonly kind: typeof TAB_KIND.INBOX }
  | { readonly kind: typeof TAB_KIND.DRAFT }
  | { readonly kind: typeof TAB_KIND.OVERVIEW }
  | {
      readonly kind: typeof TAB_KIND.AGENT;
      readonly name: string | undefined;
      readonly agent: AgentStanding | undefined;
    }
  | {
      readonly kind: typeof TAB_KIND.SUBAGENT;
      readonly name: string;
      readonly model: string | undefined;
      readonly state: GlyphState;
    }
  | {
      readonly kind: typeof TAB_KIND.CHANGES;
      readonly pullRequest?: (PullRequestMarked & Pick<AgentPullRequest, "title">) | undefined;
    }
  | {
      readonly kind: typeof TAB_KIND.TERMINAL;
      readonly title: string;
      readonly action?: RunTabLook | undefined;
    }
  | {
      readonly kind: typeof TAB_KIND.LOCAL;
      readonly title: string;
      readonly action?: RunTabLook | undefined;
    }
  | { readonly kind: typeof TAB_KIND.FILE; readonly path: string }
  | { readonly kind: typeof TAB_KIND.PAGE; readonly title: string }
  | {
      readonly kind: typeof TAB_KIND.BROWSER;
      readonly title: string | undefined;
    }
  | { readonly kind: typeof TAB_KIND.THREAD };

export interface KindLook {
  readonly icon: React.JSX.Element;
  readonly label: string;
  readonly labelReplayMasked?: boolean;
}

export function PlanGlyph({ status }: { status: TaskStatus | undefined }) {
  return status === undefined ? (
    <EntityGlyph kind={ENTITY_KIND.PLAN} />
  ) : (
    <TaskStatusMark status={status} />
  );
}

export function openPlanStanding(
  tasks: Pick<TasksControl, "region" | "activeTaskId">,
  rows: Pick<TaskListRows, "task">,
): PlanStanding | undefined {
  const { region } = tasks;

  if (region.kind === TASK_REGION.READING) {
    const listed = tasks.activeTaskId === undefined ? undefined : rows.task(tasks.activeTaskId);

    return listed === undefined ? undefined : { name: listed.name, status: listed.status };
  }

  if (region.kind !== TASK_REGION.READY) return undefined;
  const { task } = region;
  const listed = rows.task(task.id) ?? task;

  return { name: task.name, status: listed.status };
}

export function AgentMark({ provider }: { provider: ModelProvider | undefined }) {
  return provider === undefined ? <AgentPlaceholderIcon /> : <HarnessMark provider={provider} />;
}

export function SubagentMark({ model }: { model: string | undefined }) {
  const provider = model === undefined ? undefined : providerOf(model);

  return provider === undefined ? (
    <EntityGlyph kind={ENTITY_KIND.WORKER} />
  ) : (
    <HarnessMark provider={provider} />
  );
}

export function AgentGlyph({
  agent,
  showsManagerWork = false,
}: {
  agent: AgentStanding | undefined;
  showsManagerWork?: boolean;
}) {
  const status = turnHeld(agent?.turn) ? undefined : agent?.status;

  if (agent?.face !== undefined) {
    return <ManagerGlyph face={agent.face} status={status} showsWork={showsManagerWork} />;
  }

  const provider = agent === undefined ? undefined : providerOf(agent.model);
  const state = status === undefined ? GLYPH_STATE.REST : agentGlyphState(status);

  return <StateGlyph glyph={<AgentMark provider={provider} />} state={state} />;
}

export function ManagerGlyph({
  face,
  status,
  showsWork = false,
}: {
  face: ManagerFaceValue;
  status: AgentStatus | undefined;
  showsWork?: boolean;
}): React.JSX.Element {
  const facesShowWork = useFacesShowWork();
  const given = status === undefined ? GLYPH_STATE.REST : agentGlyphState(status);
  const resting = !showsWork || !facesShowWork;
  const state = given === GLYPH_STATE.WORKING && resting ? GLYPH_STATE.REST : given;
  const working = state === GLYPH_STATE.WORKING;

  const drawn = <ManagerFace face={face} size={MANAGER_FACE_SIZE.ROW} working={working} />;

  if (!working) {
    return (
      <span className="state-glyph" data-state={state}>
        {drawn}
      </span>
    );
  }

  return (
    <span
      className="state-glyph"
      data-state={state}
      role="img"
      aria-label={glyphStateWords(state, false)}
    >
      {drawn}
    </span>
  );
}

function SubagentGlyph({ model, state }: { model: string | undefined; state: GlyphState }) {
  return <StateGlyph glyph={<SubagentMark model={model} />} state={state} />;
}

export function agentEndMark(
  agent: Parameters<typeof agentFailedByFault>[0],
  hinted: boolean,
): React.JSX.Element | undefined {
  return agentFailedByFault(agent) ? stateEndMark(GLYPH_STATE.FAILED, hinted) : undefined;
}

function terminalGlyph(run: RunTabLook | undefined): React.JSX.Element {
  return run === undefined ? (
    <GLYPH.TERMINAL />
  ) : (
    runningGlyph(runActionGlyph(run.action.icon), run)
  );
}

export function tabLook(subject: TabSubject): KindLook {
  switch (subject.kind) {
    case TAB_KIND.PANEL: {
      const { tab, plan } = subject;

      if (tab === SIDE_PANEL_TAB.DESCRIPTION && plan !== undefined) {
        return {
          icon: <PlanGlyph status={plan.status} />,
          label: plan.name,
          labelReplayMasked: true,
        };
      }

      if (tab === SIDE_PANEL_TAB.INBOX && subject.thread === true) {
        return { icon: <EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />, label: TAB_WORDS.THREAD };
      }

      const { label, icon: Icon } = SIDE_PANEL_TAB_KIND[tab];

      return { icon: <Icon />, label };
    }

    case TAB_KIND.PLAN:
      return {
        icon: <PlanGlyph status={subject.status} />,
        label: subject.name,
        labelReplayMasked: true,
      };
    case TAB_KIND.INBOX:
      return { icon: <EntityGlyph kind={ENTITY_KIND.INBOX} />, label: TAB_WORDS.INBOX };
    case TAB_KIND.DRAFT:
      return { icon: <PlusIcon />, label: TAB_WORDS.NEW_AGENT };
    case TAB_KIND.OVERVIEW:
      return { icon: <DocumentIcon />, label: TAB_WORDS.OVERVIEW };
    case TAB_KIND.AGENT:
      return {
        icon: <AgentGlyph agent={subject.agent} />,
        label: subject.name ?? TAB_WORDS.AGENT,
        labelReplayMasked: subject.name !== undefined,
      };
    case TAB_KIND.SUBAGENT:
      return {
        icon: <SubagentGlyph model={subject.model} state={subject.state} />,
        label: subject.name,
        labelReplayMasked: true,
      };
    case TAB_KIND.CHANGES:
      return {
        icon:
          subject.pullRequest === undefined ? (
            <EntityGlyph kind={ENTITY_KIND.PULL_REQUEST} />
          ) : (
            <PullRequestMark pullRequest={subject.pullRequest} />
          ),
        label:
          subject.pullRequest === undefined
            ? TAB_WORDS.PULL_REQUEST
            : pullRequestLabelOf(subject.pullRequest),
        labelReplayMasked: subject.pullRequest !== undefined,
      };
    case TAB_KIND.TERMINAL:
    case TAB_KIND.LOCAL:
      return {
        icon: terminalGlyph(subject.action),
        label: subject.title,
        labelReplayMasked: true,
      };
    case TAB_KIND.FILE: {
      const { icon, label } = fileLook(subject.path);

      return { icon, label, labelReplayMasked: true };
    }

    case TAB_KIND.PAGE:
      return {
        icon: <EntityGlyph kind={ENTITY_KIND.PAGE} />,
        label: subject.title,
        labelReplayMasked: true,
      };
    case TAB_KIND.BROWSER:
      return {
        icon: <GLYPH.WEBSITE />,
        label: subject.title ?? TAB_WORDS.BROWSER,
        labelReplayMasked: subject.title !== undefined,
      };
    case TAB_KIND.THREAD:
      return { icon: <EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />, label: TAB_WORDS.THREAD };
  }
}
