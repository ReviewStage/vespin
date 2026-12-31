import { describe, expect, it } from "vitest";
import { atWordAround } from "./at-word.js";
import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import { MENTION_FROM } from "./mention-kind.js";
import {
  agentCandidate,
  MENTION_OFFER_KIND,
  type MentionCandidate,
  type MentionSources,
  mentionEmptyHidden,
  mentionOffer,
  mentionPaths,
  placedPages,
  repositoriesPathCandidates,
} from "./mention-offer.js";
import { mentionedAgentNames } from "./model-label.js";

const NONE: readonly MentionCandidate[] = [];

function offeredFiles(rows: readonly MentionCandidate[], query: string) {
  const sources: MentionSources = {
    suggested: NONE,
    managers: NONE,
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
      [{ repository: "stageinc/vespin", paths: [README] }],
      "stage",
    );

    expect(offeredFiles(rows, "files:")).toEqual([
      { name: "README.md", target: "https://github.com/stageinc/vespin/blob/HEAD/README.md" },
    ]);
  });

  it("browses each of several repositories under a folder named for it, and finds a path in each", () => {
    const rows = repositoriesPathCandidates(
      [
        { repository: "stageinc/vespin", paths: [README] },
        { repository: "stageinc/site", paths: [README] },
      ],
      "stage",
    );

    expect(offeredFiles(rows, "files:").map((row) => row.name)).toEqual(["vespin/", "site/"]);

    expect(offeredFiles(rows, "files:site/")).toEqual([
      { name: "site/", target: "https://github.com/stageinc/site" },
      { name: "README.md", target: "https://github.com/stageinc/site/blob/HEAD/README.md" },
    ]);

    expect(offeredFiles(rows, "files:readme").map((row) => row.target)).toEqual([
      "https://github.com/stageinc/vespin/blob/HEAD/README.md",
      "https://github.com/stageinc/site/blob/HEAD/README.md",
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

describe("mentionOffer category order", () => {
  const row = (kind: MentionCandidate["kind"], id: string): MentionCandidate => ({
    id,
    kind,
    name: `Alpha ${id}`,
    target: `https://vespin.dev/stage/${id}`,
  });

  const allSources: MentionSources = {
    suggested: [row(MENTION_OFFER_KIND.AGENT, "suggested")],
    managers: [row(MENTION_OFFER_KIND.AGENT, "manager")],
    agents: [row(MENTION_OFFER_KIND.AGENT, "agent")],
    tasks: [row(MENTION_OFFER_KIND.TASK, "task")],
    people: [row(MENTION_OFFER_KIND.PERSON, "person")],
    pullRequests: [row(MENTION_OFFER_KIND.PULL_REQUEST, "pr")],
    files: mentionPaths([row(MENTION_OFFER_KIND.FILE, "file")]),
    pages: [row(MENTION_OFFER_KIND.PAGE, "page")],
    threads: [row(MENTION_OFFER_KIND.THREAD, "thread")],
    automations: [row(MENTION_OFFER_KIND.AUTOMATION, "automation")],
    description: [row(MENTION_OFFER_KIND.SECTION, "section")],
    skills: [row(MENTION_OFFER_KIND.SKILL, "skill")],
    machines: [row(MENTION_OFFER_KIND.MACHINE, "machine")],
    apps: [row(MENTION_OFFER_KIND.APP, "app")],
    servers: () => [row(MENTION_OFFER_KIND.SERVER, "server")],
    connected: [{ connection: "linear", name: "Linear" }],
    dates: () => NONE,
  };

  it("lists Pull requests and Files after Tasks and places Description below Automations in Browse", () => {
    const offered = mentionOffer(allSources, "");
    const browse = offered.groups.find((group) => group.title === "Browse");

    expect(offered.groups.map((group) => group.title)).toEqual([
      "Managers",
      "People",
      "Suggested",
      "Browse",
    ]);
    expect(browse?.rows.map((item) => item.name)).toEqual([
      "Managers",
      "People",
      "Agents",
      "Tasks",
      "Pull requests",
      "Files and folders",
      "Pages",
      "Threads",
      "Automations",
      "Description",
      "Skills",
      "Dates",
      "Machines",
      "Apps",
      "MCP servers",
    ]);
  });

  it("orders equal matches by usage, with Machines beside People and Agents", () => {
    const offered = mentionOffer(allSources, "Alpha");

    expect(offered.groups.map((group) => group.title)).toEqual([
      "Managers",
      "People",
      "Machines",
      "Agents",
      "Tasks",
      "Pull requests",
      "Files and folders",
      "Pages",
      "Threads",
      "Automations",
      "Description",
      "Skills",
      "Apps",
      "MCP servers",
    ]);
  });

  it("offers the workspace's Managers, then its people, above Suggested on a bare @, four at most", () => {
    const ids = (...each: readonly string[]) =>
      each.map((id) => row(MENTION_OFFER_KIND.PERSON, id));

    const managers = ["chief", "release", "billing", "triage", "docs"].map((id) =>
      row(MENTION_OFFER_KIND.AGENT, id),
    );

    const people = ids("dean", "ada", "grace", "linus", "barbara");

    const [first, second, third] = mentionOffer({ ...allSources, people, managers }, "").groups.map(
      (group) => ({
        title: group.title,
        rows: group.rows.map((item) => ("id" in item ? item.id : item.name)),
      }),
    );

    expect(first).toEqual({
      title: "Managers",
      rows: ["chief", "release", "billing", "triage", "Show 1 more"],
    });
    expect(second).toEqual({
      title: "People",
      rows: ["dean", "ada", "grace", "linus", "Show 1 more"],
    });
    expect(third).toEqual({ title: "Suggested", rows: ["suggested"] });
  });

  it("offers a Manager, then a person whose name matches, above an agent and a task holding it", () => {
    const sources = {
      ...allSources,
      people: [{ ...row(MENTION_OFFER_KIND.PERSON, "person"), name: "Ada Lovelace" }],
      managers: [{ ...row(MENTION_OFFER_KIND.AGENT, "manager"), name: "Ada's release manager" }],
      agents: [{ ...row(MENTION_OFFER_KIND.AGENT, "agent"), name: "Ada onboarding" }],
      tasks: [{ ...row(MENTION_OFFER_KIND.TASK, "task"), name: "Invite Ada" }],
    };

    const ids = mentionOffer(sources, "Ada").groups.map((group) =>
      group.rows.flatMap((item) => ("id" in item ? [item.id] : [])),
    );

    expect(ids.slice(0, 4)).toEqual([["manager"], ["person"], ["agent"], ["task"]]);
  });

  it("finds a Manager by its personal name or its role, and by its role alone while personal names are off", () => {
    const alex = {
      title: "Performance",
      personalName: "Alex",
      model: "anthropic/claude-opus-5.5",
    };

    const first = (query: string, personalNames = true) => {
      const release = { ...alex, title: "Release", personalName: null };

      const sources = {
        ...allSources,
        managers: [
          agentCandidate({ id: "alex", ...mentionedAgentNames(alex, personalNames) }, "ada"),
          agentCandidate({ id: "release", ...mentionedAgentNames(release, personalNames) }, "ada"),
        ],
        tasks: [{ ...row(MENTION_OFFER_KIND.TASK, "task"), name: "Performance" }],
      };

      const found = mentionOffer(sources, query).groups[0]?.rows[0];

      return found !== undefined && "id" in found ? [found.name, found.detail] : undefined;
    };

    expect(first("alex")).toEqual(["Alex", "Performance"]);
    expect(first("perf")).toEqual(["Alex", "Performance"]);
    expect(first("release")).toEqual(["Release", undefined]);
    expect(first("alex", false)).toBeUndefined();
    expect(first("perf", false)).toEqual(["Performance", undefined]);
  });

  it("offers a Manager above a coding agent of the same name, and keeps each to its own kind", () => {
    const named = (id: string): MentionCandidate => ({
      ...row(MENTION_OFFER_KIND.AGENT, id),
      name: "Release",
    });

    const sources = {
      ...allSources,
      managers: [named("manager")],
      agents: [named("agent")],
    };

    const rowsOf = (query: string) =>
      mentionOffer(sources, query).groups.map((group) => ({
        title: group.title,
        ids: group.rows.flatMap((item) => ("id" in item ? [item.id] : [])),
      }));

    expect(rowsOf("Release").slice(0, 2)).toEqual([
      { title: "Managers", ids: ["manager"] },
      { title: "Agents", ids: ["agent"] },
    ]);
    expect(rowsOf("managers:Release")).toEqual([{ title: "Managers", ids: ["manager"] }]);
    expect(rowsOf("agents:Release")).toEqual([{ title: "Agents", ids: ["agent"] }]);
  });

  it("offers the best match first whatever its kind, so an app or machine named in full leads", () => {
    const named = (kind: MentionCandidate["kind"], id: string, name: string, more = {}) => ({
      ...row(kind, id),
      name,
      ...more,
    });

    const sources: MentionSources = {
      ...allSources,
      agents: [named(MENTION_OFFER_KIND.AGENT, "agent", "Dia notes")],
      tasks: [named(MENTION_OFFER_KIND.TASK, "task", "Try Dia for research")],
      apps: [named(MENTION_OFFER_KIND.APP, "dia", "Dia", { terms: ["company.thebrowser.dia"] })],
      machines: [
        named(MENTION_OFFER_KIND.MACHINE, "this-mac", "This Mac", {
          written: "Studio MacBook Pro",
          terms: ["Studio MacBook Pro", "Ada Lovelace", "macOS"],
        }),
      ],
      people: [named(MENTION_OFFER_KIND.PERSON, "ada", "Ada Lovelace")],
    };

    const firstOf = (query: string) =>
      mentionOffer(sources, query).groups.map((group) => ({
        title: group.title,
        ids: group.rows.flatMap((item) => ("id" in item ? [item.id] : [])),
      }))[0];

    expect(firstOf("Dia")).toEqual({ title: "Apps", ids: ["dia"] });
    expect(firstOf("Studio MacBook")).toEqual({ title: "Machines", ids: ["this-mac"] });
  });

  it("offers the machine a term names first, with the Machines category last under Browse", () => {
    const sources: MentionSources = {
      ...allSources,
      agents: [{ ...row(MENTION_OFFER_KIND.AGENT, "agent"), name: "Mac mic fix" }],
      tasks: [{ ...row(MENTION_OFFER_KIND.TASK, "task"), name: "Mac release" }],
      machines: [{ ...row(MENTION_OFFER_KIND.MACHINE, "studio"), name: "Mac Studio" }],
    };

    const namesOf = (query: string) =>
      mentionOffer(sources, query).groups.map((group) => [
        group.title,
        ...group.rows.map((item) => item.name),
      ]);

    expect(namesOf("mac")).toEqual([
      ["Machines", "Mac Studio"],
      ["Agents", "Mac mic fix"],
      ["Tasks", "Mac release"],
      ["Browse", "Machines"],
    ]);
    expect(namesOf("studio")).toEqual([["Machines", "Mac Studio"]]);
  });

  it("narrows connected integration servers with provider metadata for the crumb", () => {
    const offered = mentionOffer(
      {
        ...allSources,
        connected: [
          { provider: INTEGRATION_PROVIDER.LINEAR, connection: "linear", name: "Linear" },
        ],
      },
      "linear:",
    );

    expect(offered.narrowed).toEqual({
      from: MENTION_FROM.SERVERS,
      name: "Linear",
      provider: INTEGRATION_PROVIDER.LINEAR,
      back: undefined,
    });
    expect(offered.term).toBe("");
  });

  it("keeps the folder crumb while filtering inside a walked folder", () => {
    const rows = repositoriesPathCandidates(
      [
        {
          repository: "stageinc/vespin",
          paths: [
            { path: "src", folder: true },
            { path: "src/invites.ts", folder: false },
            { path: "README.md", folder: false },
          ],
        },
      ],
      "stage",
    );

    const offered = mentionOffer({ ...allSources, files: mentionPaths(rows) }, "files:src/inv");

    expect(offered.narrowed).toEqual({
      from: MENTION_FROM.FILES,
      name: "src/",
      back: "files:",
    });
    expect(offered.term).toBe("inv");
    expect(offered.groups.flatMap((group) => group.rows.map((item) => item.name))).toEqual([
      "invites.ts",
    ]);
  });
});

describe("atWordAround and mentionEmptyHidden", () => {
  it("keeps multi-word @ queries active across a single trailing space but not bare @ or double spaces", () => {
    expect(atWordAround("@Teammate ", "")).toEqual({ query: "Teammate ", rest: 0 });
    expect(atWordAround("@agents: ", "")).toEqual({ query: "agents: ", rest: 0 });
    expect(atWordAround("@ ", "")).toBeUndefined();
    expect(atWordAround("@Teammate  ", "")).toBeUndefined();
  });

  it("hides empty offers only when the narrowed term itself contains multiple words", () => {
    expect(mentionEmptyHidden("Teammate ")).toBe(false);
    expect(mentionEmptyHidden(" ")).toBe(false);
    expect(mentionEmptyHidden("Teammate invitations")).toBe(true);
  });
});
