import type { PageLine } from "@repo/features/page-wire";
import { FIXTURE_CLOSED_PANEL } from "../tasks/tasks-fixture";
import { ago } from "./clock";
import { codingAgentAnswers } from "./coding-agent";
import { SHOT_PAGE_ID, SHOT_PAGE_TITLE, SHOT_PAGE_VERSIONS } from "./page-html";
import { shotTasksView } from "./plan-document";
import type { ShotSpec } from "./shot-spec";

export const PAGE_ID = SHOT_PAGE_ID.INVITE_FLOW;

function shotPages(): PageLine[] {
  return [
    {
      id: SHOT_PAGE_ID.INVITE_FLOW,
      title: SHOT_PAGE_TITLE.INVITE_FLOW,
      version: SHOT_PAGE_VERSIONS.INVITE_FLOW,
      at: ago(3),
    },
    {
      id: SHOT_PAGE_ID.EXPIRY,
      title: SHOT_PAGE_TITLE.EXPIRY,
      version: SHOT_PAGE_VERSIONS.EXPIRY,
      at: ago(21),
    },
  ];
}

export function pagesShot(): ShotSpec {
  return {
    tasks: shotTasksView({ extra: { pages: shotPages() } }),
    sidePanel: { ...FIXTURE_CLOSED_PANEL, width: 920 },
    answers: codingAgentAnswers(),
    layout: { sidebarCollapsed: true, sidePanelTabs: [{ page: PAGE_ID }] },
  };
}
