import type { ListedAgent } from "@repo/features/agent-wire";
import { liveActivityStateOf, runningAgentsOf } from "@repo/features/live-activity-state";
import { liveActivityContentStateSchema } from "@repo/features/live-activity-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccountId, selectInboxStanding, selectLiveMark } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW } from "@repo/host/task-list-windows";
import { useMinute } from "@repo/ui-native";
import { TURN_STATUS } from "@repo/wire";
import { Schema } from "effect";
import { useEffect, useMemo, useRef } from "react";
import { useAppState } from "../host/use-app-state.js";
import { useInboxWaiting } from "../inbox/inbox-groups.js";
import { useAgentRowsOf, useAgentWindowRead, useTaskRowsOf } from "../tasks/task-windows.js";
import { liveActivityModule } from "./live-activity-module.js";

const encodeState = Schema.encodeSync(liveActivityContentStateSchema);

function selectReadsLive(state: AppStateSnapshot): boolean {
  return (
    state.tasks.listWhole === true &&
    selectInboxStanding(state) === HELD_STANDING.LIVE &&
    selectLiveMark(state) === undefined
  );
}

function waitsToStart(agent: ListedAgent): boolean {
  return agent.turn?.status === TURN_STATUS.QUEUED;
}

export function useLiveActivitySync(syncing: boolean): void {
  const userId = useAppState(selectAccountId);
  const live = useAppState(selectReadsLive) ?? false;
  const waiting = useInboxWaiting(undefined).total;
  const now = useMinute();

  const window = useAgentWindowRead(
    syncing && userId !== undefined
      ? { kind: AGENT_WINDOW.WORKING_FOR_MEMBER, workspaceId: undefined, userId }
      : undefined,
  );

  const agents = windowRows(window);
  const running = useMemo(() => runningAgentsOf(agents, now), [agents, now]);

  const { taskIds, managerIds } = useMemo(
    () => ({
      taskIds: [...new Set(running.flatMap(({ agent }) => agent.taskId ?? []))],
      managerIds: [
        ...new Set(running.flatMap(({ agent }) => [agent.id, agent.startedByAgentId ?? []].flat())),
      ],
    }),
    [running],
  );

  const tasks = useTaskRowsOf(taskIds);
  const managers = useAgentRowsOf(managerIds);

  const content = useMemo(
    () => JSON.stringify(encodeState(liveActivityStateOf({ running, tasks, managers, waiting }))),
    [running, tasks, managers, waiting],
  );

  const ready = syncing && live && window.status === WINDOW_READ.ROWS && window.settled;

  const working = running.length > 0;
  const mayEnd = !agents.some(waitsToStart);
  const ended = useRef(false);
  const sent = useRef(Promise.resolve());

  useEffect(() => {
    if (!ready || (!working && (!mayEnd || ended.current))) return;
    ended.current = !working;
    sent.current = sent.current
      .then(() => liveActivityModule.syncAgents(content))
      .catch((cause: unknown) => console.error("The Live Activity was not synced.", cause));
  }, [ready, working, mayEnd, content]);
}
