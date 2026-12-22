import { AGENT_STATUS, type AgentTranscriptMessage, MANAGER_ROLE } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ListedTasksView } from "@repo/features/tasks-view";
import { type AppStateSnapshot, OWN_TRANSCRIPT } from "@repo/host/app-state";
import { MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import { fixtureMoved } from "./fixture-moves.js";

const SCENE_PARAMETER = "scene";

const LIVE_ACTIVITY_SCENE = "live-activity";

const STAGE_MS = 2600;

const STAGES: readonly (string | undefined)[] = [
  undefined,
  "Planning the next steps",
  "Checking what the release still needs",
  undefined,
  "Run the release tests",
  undefined,
];

interface Turn {
  readonly id: string;
  readonly startedAt: number;
  readonly stage: number;
}

const plays =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get(SCENE_PARAMETER) === LIVE_ACTIVITY_SCENE;

let turn: Turn = { id: "live-activity-0", startedAt: Date.now(), stage: 0 };

let stepping = false;

let agentId: string | undefined;

function step(): void {
  const now = Date.now();

  turn =
    turn.stage === STAGES.length - 1
      ? { id: `live-activity-${now}`, startedAt: now, stage: 0 }
      : { ...turn, stage: turn.stage + 1 };
  fixtureMoved();
}

const LAID_VIEWS = new WeakMap<ListedTasksView, { turn: Turn; laid: ListedTasksView }>();

export function liveActivityTasksView(view: ListedTasksView): ListedTasksView {
  const agents = view.taskAgents;

  if (!plays || agents === undefined) return view;
  const kept = LAID_VIEWS.get(view);

  if (kept?.turn === turn) return kept.laid;
  agentId = agents.find((agent) => agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF)?.id;

  if (!stepping) {
    stepping = true;
    setInterval(step, STAGE_MS);
  }

  const laid: ListedTasksView = {
    ...view,
    taskAgents: agents.map((agent) => {
      if (agent.id !== agentId) return agent;
      const { settledAt: _settled, ...rest } = agent;

      return {
        ...rest,
        status: AGENT_STATUS.RUNNING,
        runStartedAt: turn.startedAt,
        turnId: turn.id,
        turn: {
          id: turn.id,
          queuedAt: turn.startedAt,
          status: TURN_STATUS.RUNNING,
        },
      };
    }),
  };

  LAID_VIEWS.set(view, { turn, laid });

  return laid;
}

function turnJournal(): AgentTranscriptMessage {
  const activity = STAGES[turn.stage];

  return {
    id: `${turn.id}-journal`,
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }],
    startedAt: turn.startedAt,
    ...(activity === undefined ? undefined : { activity }),
  };
}

const LAID_STATES = new WeakMap<AppStateSnapshot, { turn: Turn; laid: AppStateSnapshot }>();

export function liveActivityAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (!plays || agentId === undefined) return state;
  const kept = LAID_STATES.get(state);

  if (kept?.turn === turn) return kept.laid;
  const transcripts = state[LIVE_READ.TRANSCRIPT];
  const held = transcripts[agentId]?.[OWN_TRANSCRIPT]?.rows;

  const laid: AppStateSnapshot = {
    ...state,
    [LIVE_READ.TRANSCRIPT]: {
      ...transcripts,
      [agentId]: {
        ...transcripts[agentId],
        [OWN_TRANSCRIPT]: {
          rows: {
            pages: 1,
            ...held,
            messages: [...(held?.messages ?? []), turnJournal()],
          },
        },
      },
    },
  };

  LAID_STATES.set(state, { turn, laid });

  return laid;
}
