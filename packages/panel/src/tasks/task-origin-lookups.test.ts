// @vitest-environment jsdom

import {
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import type { ListedPullRequest, TaskSummary } from "@repo/features/task-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement, Profiler, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { actorName } from "../actor-model.js";
import { PanelHostData } from "../host-data.js";
import { PullRequestOrigin } from "./pull-request-origin.js";
import { useTaskOrigin } from "./use-task-origin.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

function task(id: string, name = id): TaskSummary {
  return { id, workspaceId: "workspace", name, createdAt: 1, updatedAt: 1, repository: null };
}

function agent(id: string, title: string): ListedAgent {
  return {
    id,
    taskId: "task",
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
    startedBy: { userId: "user", name: "Reader" },
  };
}

function listed(agentId: string, number: number): ListedPullRequest {
  return {
    agentId,
    taskId: "task",
    pullRequest: {
      number,
      title: "Title",
      url: `https://github.com/Acme/app/pull/${number}`,
      state: PULL_REQUEST_STATE.OPEN,
      checks: CHECK_SUMMARY.NONE,
      additions: 1,
      deletions: 1,
      changedFiles: 1,
    },
  };
}

function mounted(following: ReturnType<typeof taskListFollowing>) {
  const commits = { count: 0 };
  const root = createRoot(document.createElement("div"));
  roots.push(root);

  const draw = (children: ReactNode) =>
    act(() =>
      root.render(
        createElement(PanelHostData, {
          client: new QueryClient(),
          taskList: following.collections,
          children: createElement(
            Profiler,
            {
              id: "origin",
              onRender: () => {
                commits.count += 1;
              },
            },
            children,
          ),
        }),
      ),
    );

  return { commits, draw };
}

test("a task's origin is drawn again only when the agent it names moves, and not while unasked", () => {
  const following = taskListFollowing();
  let version = 0;

  const lay = (taskAgents: readonly ListedAgent[], tasks: readonly TaskSummary[]) =>
    act(() => {
      version += 1;
      following.write(version, { tasks, taskAgents });
    });

  let drawn: string | undefined;

  function Probe({ asked }: { asked: boolean }) {
    const originOf = useTaskOrigin(asked);

    if (asked) {
      const actor = originOf({ origin: { actor: "agent", agentId: "maker" } });
      drawn = actor === undefined ? undefined : actorName(actor);
    }

    return null;
  }

  lay([agent("maker", "Maker"), agent("other", "Other")], [task("task")]);
  const { commits, draw } = mounted(following);
  draw(createElement(Probe, { asked: true }));

  expect(drawn).toBe("Maker");
  const settled = commits.count;

  lay(
    [
      { ...agent("maker", "Maker"), turnId: "turn" },
      agent("other", "Renamed"),
      agent("new", "New"),
    ],
    [task("task", "Renamed"), task("new")],
  );

  expect({ drawn, commits: commits.count }).toEqual({ drawn: "Maker", commits: settled });

  lay([agent("maker", "Remade")], [task("task")]);

  expect({ drawn, commits: commits.count }).toEqual({ drawn: "Remade", commits: settled + 1 });

  draw(createElement(Probe, { asked: false }));
  const closed = commits.count;
  lay([agent("maker", "Moved while closed")], [task("task")]);

  expect(commits.count).toBe(closed);

  draw(createElement(Probe, { asked: true }));

  expect(drawn).toBe("Moved while closed");
});

test("a pull request's origin is drawn again only when an agent lists that pull request", () => {
  const following = taskListFollowing();
  let version = 0;

  const lay = (agentPullRequests: readonly ListedPullRequest[]) =>
    act(() => {
      version += 1;
      following.write(version, { tasks: [], agentPullRequests });
    });

  lay([listed("other", 1)]);
  const { commits, draw } = mounted(following);
  draw(
    createElement(PullRequestOrigin, {
      pullRequest: { workspaceId: "workspace", repository: "acme/app", number: 7 },
      openerId: undefined,
      openedAt: undefined,
    }),
  );
  const settled = commits.count;

  lay([listed("other", 2), listed("new", 3)]);

  expect(commits.count).toBe(settled);

  lay([listed("other", 2), listed("opener", 7)]);

  expect(commits.count).toBe(settled + 1);
});
