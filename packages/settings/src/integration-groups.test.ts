import { serverRows } from "@repo/features/agent-servers-model";
import { CONNECTION_HEALTH } from "@repo/features/integration-health";
import { INTEGRATION_PROVIDER, INTEGRATION_STATUS } from "@repo/features/integration-wire";
import { expect, test } from "vitest";
import { integrationGroups } from "./integration-groups.js";

const { GITHUB, LINEAR, NOTION, SLACK } = INTEGRATION_PROVIDER;

const LISTED: ReadonlySet<string> = new Set([GITHUB, LINEAR, NOTION, SLACK]);

function grouped(query: string) {
  const rows = serverRows({
    statusOf: (server) =>
      server === LINEAR ? INTEGRATION_STATUS.CONNECTED : INTEGRATION_STATUS.DISCONNECTED,
    healthOf: () => ({ kind: CONNECTION_HEALTH.CHECKING }),
    signInOf: () => undefined,
    accountsOf: () => [],
    readFailed: false,
    disabled: [],
  }).filter((row) => LISTED.has(row.provider));

  const groups = integrationGroups(rows, query, {
    workspace: { github: { login: "acme-dev", active: true } },
    integrations: {
      linear: { configured: true, organizations: [{ organizationId: "linear", name: "Acme" }] },
      sentry: { configured: false, installations: [] },
      slack: { configured: true, team: { id: "T0ACME", name: "Acme HQ" } },
    },
  });

  return groups.flatMap(({ heading, apps }) =>
    apps.map((app) => [heading, app.rows[0]?.provider, app.workspaceNames]),
  );
}

test("an app you and the workspace both connected stands under You alone, and the workspace's own under Workspace", () => {
  expect(grouped("")).toEqual([
    ["You", LINEAR, undefined],
    ["Workspace", GITHUB, ["acme-dev"]],
    ["Workspace", SLACK, ["Acme HQ"]],
    ["Not connected", NOTION, undefined],
  ]);
});

test("a workspace account's name finds its app", () => {
  expect(grouped("acme hq")).toEqual([["Workspace", SLACK, ["Acme HQ"]]]);
});
