import { expect, it } from "vitest";
import { ACT_KIND } from "../acts.js";
import { AT_HEAD, NO_REPOSITORY } from "../app-state.js";
import {
  agentPullRequestQuery,
  repositoryFileQuery,
  repositoryFolderQuery,
  repositoryPathsQuery,
} from "./index.js";

const TASK = { taskId: "invites" };

const REPOSITORY = { workspaceId: "acme", repository: "acme/web" };

it("reads a file at the head or at its commit, and follows it by its own place", () => {
  expect(repositoryFileQuery(TASK, "src/seats.ts").asked).toEqual({
    ids: ["invites", NO_REPOSITORY, AT_HEAD, "src/seats.ts"],
    follow: {
      kind: ACT_KIND.TASKS_FILE_FOLLOW,
      retry: ACT_KIND.TASKS_FILE_RETRY,
      key: { ...TASK, path: "src/seats.ts" },
    },
  });

  expect(repositoryFileQuery(REPOSITORY, "src/seats.ts", "c0ffee").asked).toMatchObject({
    ids: ["acme", "acme/web", "c0ffee", "src/seats.ts"],
    follow: { key: { ...REPOSITORY, path: "src/seats.ts", ref: "c0ffee" } },
  });
});

it("reads a folder and a whole path list by the task's repository, and rests where asked", () => {
  const place = { ...TASK, repository: "acme/web" };

  expect(repositoryFolderQuery(place, "src").asked).toEqual({
    ids: ["invites", "acme/web", "src"],
    follow: {
      kind: ACT_KIND.TASKS_FOLDER_FOLLOW,
      retry: ACT_KIND.TASKS_FOLDER_RETRY,
      key: { ...place, path: "src" },
    },
  });

  expect(repositoryPathsQuery(place, { rests: true }).asked).toEqual({
    ids: ["invites", "acme/web"],
    follow: {
      kind: ACT_KIND.TASKS_PATHS_FOLLOW,
      retry: ACT_KIND.TASKS_PATHS_RETRY,
      key: place,
    },
    rests: true,
  });
});

it("asks nothing for paths with no place, or a pull request with no agent", () => {
  expect(repositoryPathsQuery(undefined).asked).toBeUndefined();
  expect(agentPullRequestQuery(undefined).asked).toBeUndefined();
  expect(agentPullRequestQuery("scout").asked).toMatchObject({
    ids: ["scout"],
    follow: { kind: ACT_KIND.AGENTS_PULL_REQUEST_FOLLOW, key: { agentId: "scout" } },
  });
});
