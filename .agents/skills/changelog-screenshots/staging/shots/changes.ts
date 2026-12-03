import type { CodingAgentChangesAnswerView } from "@repo/features/coding-agent-view";
import { ACT_KIND } from "@repo/host/acts";
import { FIXTURE_CLOSED_PANEL } from "../tasks/tasks-fixture";
import { pullRequestFiles } from "./changes-files";
import { codingAgentAnswers } from "./coding-agent";
import { SHOT_ID, shotTasksView } from "./plan-document";
import type { ShotSpec } from "./shot-spec";

function changesAnswer(): CodingAgentChangesAnswerView {
  return {
    pullRequest: {
      url: "https://github.com/acme/relay/pull/214",
      truncated: false,
      files: pullRequestFiles(),
    },
  };
}

export function changesShot(): ShotSpec {
  const changes = changesAnswer();
  return {
    tasks: shotTasksView({}),
    sidePanel: { ...FIXTURE_CLOSED_PANEL, width: 900 },
    answers: {
      ...codingAgentAnswers(),
      [ACT_KIND.CODING_AGENTS_CHANGES]: (payload) =>
        payload.agentId === SHOT_ID.AGENT ? changes : { pullRequest: null },
    },
    layout: {
      sidebarCollapsed: true,
      mainTab: { agent: SHOT_ID.AGENT },
      sidePanelTabs: [{ changes: SHOT_ID.AGENT }],
    },
  };
}
