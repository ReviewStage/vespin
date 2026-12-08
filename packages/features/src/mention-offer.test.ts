import { describe, expect, it } from "vitest";
import {
  type MentionCandidate,
  type MentionSources,
  mentionOffer,
  mentionPaths,
  placedPages,
  repositoriesPathCandidates,
} from "./mention-offer.js";

const NONE: readonly MentionCandidate[] = [];

function offeredFiles(rows: readonly MentionCandidate[], query: string) {
  const sources: MentionSources = {
    suggested: NONE,
    agents: NONE,
    tasks: NONE,
    people: NONE,
    description: NONE,
    pages: NONE,
    files: mentionPaths(rows),
    threads: NONE,
    automations: NONE,
    pullRequests: NONE,
    machines: NONE,
    dates: () => NONE,
  };

  return mentionOffer(sources, query).groups.flatMap((group) =>
    group.rows.flatMap((row) => ("target" in row ? [{ name: row.name, target: row.target }] : [])),
  );
}

const README = { path: "README.md", folder: false };

describe("repositoriesPathCandidates", () => {
  it("offers a lone repository's files as a task agent's picker does, with no repository folder", () => {
    const rows = repositoriesPathCandidates(
      [{ repository: "ReviewStage/vespin", paths: [README] }],
      "stage",
    );

    expect(offeredFiles(rows, "files:")).toEqual([
      { name: "README.md", target: "https://github.com/ReviewStage/vespin/blob/HEAD/README.md" },
    ]);
  });

  it("browses each of several repositories under a folder named for it, and finds a path in each", () => {
    const rows = repositoriesPathCandidates(
      [
        { repository: "ReviewStage/vespin", paths: [README] },
        { repository: "ReviewStage/site", paths: [README] },
      ],
      "stage",
    );

    expect(offeredFiles(rows, "files:").map((row) => row.name)).toEqual(["vespin/", "site/"]);

    expect(offeredFiles(rows, "files:site/")).toEqual([
      { name: "site/", target: "https://github.com/ReviewStage/site" },
      { name: "README.md", target: "https://github.com/ReviewStage/site/blob/HEAD/README.md" },
    ]);

    expect(offeredFiles(rows, "files:readme").map((row) => row.target)).toEqual([
      "https://github.com/ReviewStage/vespin/blob/HEAD/README.md",
      "https://github.com/ReviewStage/site/blob/HEAD/README.md",
    ]);
  });

  it("browses an owner folder rather than linking it, where two repositories share a name", () => {
    const rows = repositoriesPathCandidates(
      [
        { repository: "acme/web", paths: [README] },
        { repository: "other/web", paths: [README] },
        { repository: "team/acme", paths: [README] },
      ],
      "stage",
    );

    expect(offeredFiles(rows, "files:").map((row) => row.name)).toEqual([
      "acme/",
      "other/",
      "team/",
    ]);

    expect(offeredFiles(rows, "files:acme/")).toEqual([
      { name: "web/", target: "https://github.com/acme/web" },
    ]);

    expect(offeredFiles(rows, "files:team/acme/")).toEqual([
      { name: "acme/", target: "https://github.com/team/acme" },
      { name: "README.md", target: "https://github.com/team/acme/blob/HEAD/README.md" },
    ]);
  });
});

describe("placedPages", () => {
  it("keeps the place's own pages here and the workspace's others elsewhere, newest first", () => {
    const page = (id: string, at: number) => ({ id, at });

    const placed = placedPages(
      {
        task: {
          own: { rows: [page("own-task-page", 1)] },
          other: { rows: [page("other-task-page", 2)] },
          outside: { rows: [page("outside-page", 9)] },
        },
        agent: { manager: { rows: [page("manager-page", 3)] } },
      },
      { taskId: "own" },
      (place) =>
        "taskId" in place
          ? place.taskId === "other"
            ? "Other task"
            : undefined
          : "Release manager",
    );

    expect(placed.here.map((each) => each.page.id)).toEqual(["own-task-page"]);
    expect(placed.elsewhere.map((each) => [each.page.id, each.where])).toEqual([
      ["manager-page", "Release manager"],
      ["other-task-page", "Other task"],
    ]);
  });
});
