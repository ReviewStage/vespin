import { PAGE_SHOWER, type PageVersion } from "@repo/features/page-wire";
import {
  TASK_CALL_FAILURE,
  type TasksPageAnswer,
  type TasksPageParams,
} from "@repo/features/tasks-view";
import { FIXTURE_FALLBACKS_PAGE } from "./fixture-fallbacks-agent.js";

export const FIXTURE_IDS = {
  WORKSPACE: "workspace-personal",
  TASK: "0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60",
  AGENT: "4c8e2a6b-1d3f-4e5a-9b7c-2d4e6f8a0b1c",
  PAGE: "7a1c3e5b-9d2f-4a6c-8e0b-5f7a9c1e3b5d",
  MANAGER_PAGE: "2b8d4f6a-0c1e-4d3b-9a5f-7e9c1b3d5f7a",
} as const;

export const FIXTURE_TASK_NAME = "Teammate invitations";

function funnelPage(version: number, at: string, steps: readonly (readonly [string, number])[]) {
  const rows = steps.map(([step, invites]) => `<tr><td>${step}</td><td>${invites}</td></tr>`);

  return {
    id: FIXTURE_IDS.PAGE,
    title: "Invite funnel",
    version,
    at: Date.parse(at),
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: FIXTURE_IDS.AGENT },
    html: [
      "<!doctype html><html><head><meta charset='utf-8'><title>Invite funnel</title><style>",
      "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
      "table{border-collapse:collapse;margin-top:12px}td,th{padding:6px 12px;border-bottom:1px solid var(--app-border);text-align:left}",
      "td:last-child{text-align:right;font-variant-numeric:tabular-nums}",
      "</style></head><body>",
      "<p>Invites sent in the staging workspace over seven days, and how far each got.</p>",
      "<table><tr><th>Step</th><th>Invites</th></tr>",
      ...rows,
      "</table></body></html>",
    ].join(""),
  } satisfies PageVersion;
}

const FIXTURE_PAGE_FIRST = funnelPage(1, "2026-10-07T16:47:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
]);

export const FIXTURE_PAGE: PageVersion = funnelPage(2, "2026-10-07T16:51:00Z", [
  ["Sent", 120],
  ["Opened", 94],
  ["Accepted", 71],
  ["Expired", 9],
]);

export const FIXTURE_MANAGER_PAGE: PageVersion = {
  id: FIXTURE_IDS.MANAGER_PAGE,
  title: "Release plan",
  version: 1,
  at: Date.parse("2026-10-07T17:05:00Z"),
  shownBy: { kind: PAGE_SHOWER.AGENT, agentId: "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8" },
  html: [
    "<!doctype html><html><head><meta charset='utf-8'><title>Release plan</title><style>",
    "html,body{margin:0;padding:0}",
    "body{font:var(--app-text-size) / var(--app-text-leading) var(--app-font-sans);color:var(--app-foreground)}",
    "ol{padding-left:20px}li{margin:6px 0}.done{color:var(--app-muted-foreground);text-decoration:line-through}",
    "</style></head><body>",
    "<p>What ships in the invitations release, in the order it lands.</p><ol>",
    "<li class='done'>Invite a teammate by email</li>",
    "<li>Resend button on pending invites</li>",
    "<li>Audit log line for each invite</li>",
    "</ol></body></html>",
  ].join(""),
};

const FIXTURE_PAGE_VERSIONS: readonly PageVersion[] = [
  FIXTURE_PAGE_FIRST,
  FIXTURE_PAGE,
  FIXTURE_FALLBACKS_PAGE,
  FIXTURE_MANAGER_PAGE,
];

export function fixturePage(page: TasksPageParams): TasksPageAnswer {
  const version = FIXTURE_PAGE_VERSIONS.find(
    (each) => each.id === page.pageId && each.version === page.version,
  );

  return version === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: version };
}

export function fixtureNewestPage(pageId: string): TasksPageAnswer {
  const newest = FIXTURE_PAGE_VERSIONS.filter(({ id }) => id === pageId).at(-1);

  return newest === undefined ? { failure: TASK_CALL_FAILURE.UNANSWERED } : { page: newest };
}
