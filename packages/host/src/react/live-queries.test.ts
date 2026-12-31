import { AUTOMATION_FOLLOW } from "@repo/features/automation-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import { type AppStateSnapshot, EVERY_WORKSPACE } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING } from "../held-read.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  agentFollowersQuery,
  automationRunsQuery,
  automationWorkspaceRunsQuery,
  githubTokenQuery,
  HostDataProvider,
  type HostFollow,
  integrationToolsQuery,
  machinesQuery,
  modelsQuery,
  repositoryListQuery,
  tokenRepositoriesQuery,
  useLiveRead,
  useLiveReads,
  workspaceAutomationsQuery,
  workspaceIntegrationsQuery,
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

async function mounted<Read>(useRead: () => Read) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: Read[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AUTOMATIONS_FOLLOW]: opened,
    [ACT_KIND.AUTOMATIONS_RETRY]: retried,
    [ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW]: opened,
    [ACT_KIND.INTEGRATIONS_TOOLS_RETRY]: retried,
    [ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW]: opened,
    [ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY]: retried,
    [ACT_KIND.TASKS_REPOSITORIES_FOLLOW]: opened,
    [ACT_KIND.TASKS_REPOSITORIES_RETRY]: retried,
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW]: opened,
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY]: retried,
    [ACT_KIND.GITHUB_TOKEN_FOLLOW]: opened,
    [ACT_KIND.GITHUB_TOKEN_RETRY]: retried,
    [ACT_KIND.AGENTS_FOLLOWERS_FOLLOW]: opened,
    [ACT_KIND.AGENTS_FOLLOWERS_RETRY]: retried,
    [ACT_KIND.MACHINES_FOLLOW]: opened,
    [ACT_KIND.MACHINES_RETRY]: retried,
    [ACT_KIND.AGENTS_MODELS_FOLLOW]: opened,
    [ACT_KIND.AGENTS_MODELS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader() {
    draws.push(useRead());

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: these queries open and retry the acts named above alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Reader))),
  );

  return {
    opened,
    retried,
    stopped,
    now: () => draws.at(-1),
    write: (moved: Partial<AppStateSnapshot>) => act(async () => appState.write(snapshot(moved))),
    draw: () =>
      act(async () => page.update(createElement(HostDataProvider, props, createElement(Reader)))),
    leave: () => act(async () => page.unmount()),
  };
}

it("follows a workspace's automations, says a failed read, tries it again, and lets go", async () => {
  const page = await mounted(() => useLiveRead(workspaceAutomationsQuery("acme")));
  const key = { kind: AUTOMATION_FOLLOW.WORKSPACE, id: "acme" };

  expect(page.opened.mock.calls).toEqual([[key]]);
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await page.write({ [LIVE_READ.AUTOMATIONS]: { acme: { failed: true } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => page.now()?.retry());
  expect(page.retried.mock.calls).toEqual([[key]]);

  await page.write({ [LIVE_READ.AUTOMATIONS]: { acme: { rows: [], failed: true } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.LIVE, value: [] });

  await page.write({});
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await page.leave();
  expect(page.stopped).toHaveBeenCalledOnce();
});

it("follows and retries runs and integrations by their own keys, each read from its own slice", async () => {
  const integrations = {
    linear: { configured: true, organizations: [] },
    sentry: { configured: true, installations: [] },
    slack: { configured: true },
  };

  const page = await mounted(() => [
    useLiveRead(automationRunsQuery("nightly")),
    useLiveRead(automationWorkspaceRunsQuery("acme")),
    useLiveRead(workspaceIntegrationsQuery("acme")),
  ]);

  const keys = [
    [{ kind: AUTOMATION_FOLLOW.RUNS, id: "nightly" }],
    [{ kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id: "acme" }],
    [{ workspaceId: "acme" }],
  ];

  expect(page.opened.mock.calls).toEqual(keys);
  await act(async () => page.now()?.forEach(({ retry }) => void retry()));
  expect(page.retried.mock.calls).toEqual(keys);

  await page.write({
    [LIVE_READ.AUTOMATION_RUNS]: { nightly: { rows: [] } },
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: { acme: { failed: true } },
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: { acme: { rows: integrations } },
  });
  expect(page.now()?.map(({ held }) => held)).toEqual([
    { standing: HELD_STANDING.LIVE, value: [] },
    { standing: HELD_STANDING.NEVER_FAILED },
    { standing: HELD_STANDING.LIVE, value: integrations },
  ]);
});

it("follows and retries GitHub's repositories by workspace, and its token by account", async () => {
  const page = await mounted(() => [
    useLiveRead(repositoryListQuery("acme")),
    useLiveRead(tokenRepositoriesQuery("acme")),
    useLiveRead(githubTokenQuery("ada")),
  ]);

  const keys = [[{ workspaceId: "acme" }], [{ workspaceId: "acme" }], [undefined]];

  expect(page.opened.mock.calls).toEqual(keys);
  await act(async () => page.now()?.forEach(({ retry }) => void retry()));
  expect(page.retried.mock.calls).toEqual(keys);

  await page.write({
    [LIVE_READ.REPOSITORY_LISTS]: { acme: { failed: true } },
    [LIVE_READ.TOKEN_REPOSITORIES]: { acme: { rows: [] } },
    [LIVE_READ.GITHUB_TOKEN]: { ada: { rows: { token: null } }, grace: { failed: true } },
  });
  expect(page.now()?.map(({ held }) => held)).toEqual([
    { standing: HELD_STANDING.NEVER_FAILED },
    { standing: HELD_STANDING.LIVE, value: [] },
    { standing: HELD_STANDING.LIVE, value: { token: null } },
  ]);
});

it("follows and retries every workspace's repositories by no workspace of its own", async () => {
  const page = await mounted(() => useLiveRead(repositoryListQuery(EVERY_WORKSPACE)));

  expect(page.opened.mock.calls).toEqual([[{}]]);
  await act(async () => page.now()?.retry());
  expect(page.retried.mock.calls).toEqual([[{}]]);

  await page.write({ [LIVE_READ.REPOSITORY_LISTS]: { [EVERY_WORKSPACE]: { failed: true } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
});

it("follows and retries a manager's followers by workspace and agent, and machines by account", async () => {
  const page = await mounted(() => [
    useLiveRead(agentFollowersQuery("acme", "scout")),
    useLiveRead(machinesQuery("ada")),
  ]);

  const keys = [[{ workspaceId: "acme", agentId: "scout" }], [undefined]];

  expect(page.opened.mock.calls).toEqual(keys);
  await act(async () => page.now()?.forEach(({ retry }) => void retry()));
  expect(page.retried.mock.calls).toEqual(keys);

  await page.write({
    [LIVE_READ.AGENT_FOLLOWERS]: { acme: { scout: { failed: true }, other: { rows: [] } } },
    [LIVE_READ.MACHINES]: { ada: { rows: [] }, grace: { failed: true } },
  });
  expect(page.now()?.map(({ held }) => held)).toEqual([
    { standing: HELD_STANDING.NEVER_FAILED },
    { standing: HELD_STANDING.LIVE, value: [] },
  ]);
});

it("follows and retries the account's models, reading no other account's or workspace's", async () => {
  const page = await mounted(() => useLiveRead(modelsQuery("ada", "acme")));

  expect(page.opened.mock.calls).toEqual([[{ workspaceId: "acme" }]]);
  await act(async () => page.now()?.retry());
  expect(page.retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await page.write({
    [LIVE_READ.MODELS]: {
      ada: { acme: { failed: true }, other: { rows: { models: [] } } },
      grace: { acme: { rows: { models: [] } } },
    },
  });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });

  await page.write({ [LIVE_READ.MODELS]: { ada: { acme: { rows: { models: [] } } } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.LIVE, value: { models: [] } });
});

it("reads the models it rests on without following them, and follows once it stops resting", async () => {
  let resting = true;

  const page = await mounted(() =>
    useLiveRead(modelsQuery("ada", "acme", resting ? { rests: true } : undefined)),
  );

  const live = { standing: HELD_STANDING.LIVE, value: { models: [] } };

  await page.write({ [LIVE_READ.MODELS]: { ada: { acme: { rows: { models: [] } } } } });
  expect(page.now()?.held).toEqual(live);
  expect(page.opened).not.toHaveBeenCalled();

  resting = false;
  await page.draw();
  expect(page.now()?.held).toEqual(live);
  expect(page.opened.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  resting = true;
  await page.draw();
  expect(page.now()?.held).toEqual(live);
  expect(page.stopped).toHaveBeenCalledOnce();
});

it("opens and retries nothing until a workspace, an automation, or an account is named", async () => {
  const page = await mounted(() => [
    useLiveRead(workspaceAutomationsQuery(undefined)),
    useLiveRead(automationRunsQuery(undefined)),
    useLiveRead(automationWorkspaceRunsQuery(undefined)),
    useLiveRead(workspaceIntegrationsQuery(undefined)),
    useLiveRead(githubTokenQuery(undefined)),
    useLiveRead(agentFollowersQuery(undefined, "scout")),
    useLiveRead(machinesQuery(undefined)),
    useLiveRead(repositoryListQuery(undefined)),
    useLiveRead(modelsQuery(undefined, "acme")),
    useLiveRead(modelsQuery("ada", undefined)),
  ]);

  await act(async () => page.now()?.forEach(({ retry }) => void retry()));
  expect(page.opened).not.toHaveBeenCalled();
  expect(page.retried).not.toHaveBeenCalled();
});

it("reads a changing list of servers' tools, keeping the follow of each that stays", async () => {
  let names = ["linear", "notion-2"];
  let resting = false;

  const page = await mounted(() =>
    useLiveReads(
      names.map((name) => integrationToolsQuery("acme", name, resting ? { rests: true } : {})),
    ),
  );

  const linear = { provider: "linear", workspaceId: "acme" };
  const notion = { provider: "notion", connection: "notion-2", workspaceId: "acme" };
  const sentry = { provider: "sentry", workspaceId: "acme" };
  const standings = () => page.now()?.map(({ held }) => held.standing);

  expect(page.opened.mock.calls).toEqual([[linear], [notion]]);
  await page.write({
    [LIVE_READ.INTEGRATION_TOOLS]: {
      acme: { linear: { rows: { tools: [] } }, "notion-2": { failed: true } },
      other: { sentry: { failed: true } },
    },
  });
  expect(standings()).toEqual([HELD_STANDING.LIVE, HELD_STANDING.NEVER_FAILED]);
  await act(async () => page.now()?.[1]?.retry());
  expect(page.retried.mock.calls).toEqual([[notion]]);

  names = ["sentry", "notion-2"];
  await page.draw();
  expect(standings()).toEqual([HELD_STANDING.NEVER, HELD_STANDING.NEVER_FAILED]);
  expect(page.opened.mock.calls).toEqual([[linear], [notion], [sentry]]);
  expect(page.stopped).toHaveBeenCalledOnce();

  resting = true;
  await page.draw();
  expect(standings()).toEqual([HELD_STANDING.NEVER, HELD_STANDING.NEVER_FAILED]);
  expect(page.opened).toHaveBeenCalledTimes(3);
  expect(page.stopped).toHaveBeenCalledTimes(3);

  resting = false;
  await page.draw();
  await page.leave();
  expect(page.stopped).toHaveBeenCalledTimes(5);
});

it("follows no tools of a server no integration names, or before a workspace is known", async () => {
  const page = await mounted(() =>
    useLiveReads([
      integrationToolsQuery("acme", "nobody"),
      integrationToolsQuery(undefined, "linear"),
    ]),
  );

  await act(async () => page.now()?.forEach(({ retry }) => void retry()));
  expect(page.opened).not.toHaveBeenCalled();
  expect(page.retried).not.toHaveBeenCalled();
});
