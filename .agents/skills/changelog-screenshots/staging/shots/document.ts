import { FIXTURE_CLOSED_PANEL } from "../tasks/tasks-fixture";
import { codingAgentAnswers } from "./coding-agent";
import { shotTasksView } from "./plan-document";
import type { ShotSpec } from "./shot-spec";

export function documentShot(): ShotSpec {
  return {
    tasks: shotTasksView({}),
    sidePanel: FIXTURE_CLOSED_PANEL,
    answers: codingAgentAnswers(),
    layout: { sidebarCollapsed: true },
  };
}
