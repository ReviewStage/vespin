import { NO_TASK_SECTIONS } from "@repo/features/task-sections-model";
import { IDLE_TASKS_VIEW, type TasksView } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { afterEach, expect, it } from "vitest";
import { agentPinnedNow } from "../agents/agent-pins.js";
import { appState } from "../host/use-app-state.js";
import { sectionNow } from "./sections-now.js";

const SECTION = {
  id: "5b0c4c0e-6a57-4c0c-9d53-0a4c3a1f7e01",
  workspaceId: "workspace-1",
  title: "Later",
  createdAt: 1,
};

const AGENT_ID = "5b0c4c0e-6a57-4c0c-9d53-0a4c3a1f7e02";

function delivered(tasks: Partial<TasksView>): void {
  // SAFETY: the readers under test read only the document's tasks.
  appState.write({ tasks: { ...IDLE_TASKS_VIEW, ...tasks } } as AppStateSnapshot);
}

afterEach(() => appState.write(undefined));

it("a press on a row drawn before the host's last delivery starts from that delivery: a new icon keeps the section's new name", () => {
  delivered({ taskSections: { ...NO_TASK_SECTIONS, sections: [{ ...SECTION, title: "Soon" }] } });
  expect(sectionNow(SECTION).title).toBe("Soon");
});

it("a second pin press before the screen redraws finds the agent already pinned", () => {
  delivered({ taskAgentPins: [] });
  expect(agentPinnedNow(AGENT_ID)).toBe(false);
  delivered({ taskAgentPins: [{ agentId: AGENT_ID, taskId: null, pinnedAt: 1 }] });
  expect(agentPinnedNow(AGENT_ID)).toBe(true);
});
