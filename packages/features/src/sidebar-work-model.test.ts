import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import {
  agentWork,
  sidebarWork,
  WORK_ROW,
  WORK_SECTION,
  type WorkFolds,
  type WorkRow,
  type WorkSectionKind,
  workAgentsDrawn,
  workRows,
} from "./sidebar-work-model.js";

function listed(id: string, rest: Partial<ListedAgent> = {}): ListedAgent {
  return {
    id,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace-1",
    repository: null,
    ...rest,
  };
}

const RUNNING = { status: AGENT_STATUS.RUNNING } as const;

const APPROVAL = {
  id: "approval",
  toolUseId: "tool-use",
  toolName: "Bash",
  title: "Run a command",
  input: {},
  askedAt: 1,
} as const;

const manager = (id: string, rest: Partial<ListedAgent> = {}) =>
  listed(id, { kind: AGENT_KIND.MANAGER, ...rest });

const CHIEF = manager("chief", RUNNING);

const PRODUCT = manager("product");

const RELEASES = manager("releases", RUNNING);

const DOCS = manager("docs");

const WORK = sidebarWork({
  chief: CHIEF,
  managers: [PRODUCT, RELEASES, DOCS],
  byManager: new Map([
    [CHIEF.id, [listed("chief-done", { taskId: "chief-task" })]],
    [
      PRODUCT.id,
      [
        listed("split-done", { taskId: "split" }),
        listed("split-busy", { taskId: "split", ...RUNNING }),
        listed("asking", { taskId: "asks", pendingApprovals: [APPROVAL], ...RUNNING }),
        listed("asked-done", { taskId: "asked" }),
        listed("asked-busy", { taskId: "asked", ...RUNNING }),
        listed("solo", { taskId: "solo-task", status: AGENT_STATUS.STARTING }),
      ],
    ],
  ]),
  other: [listed("loose", RUNNING), listed("loose-done")],
  taskListed: () => true,
  workOf: (agent) => agentWork(agent, new Set(["asked-done"])),
});

const OPEN: WorkFolds = {
  sectionOpen: () => true,
  managerOpen: () => true,
  taskOpen: () => false,
};

const drawn = (rows: readonly WorkRow<ListedAgent>[]) =>
  rows.map((row) => `${"  ".repeat(row.depth)}${row.kind} ${row.agent.id}`);

it("puts a task in In progress while an agent on it works and none has an open ask, and everything else in Waiting", () => {
  expect({
    inProgress: drawn(workRows(WORK.inProgress, OPEN, undefined)),
    waiting: drawn(workRows(WORK.waiting, OPEN, undefined)),
    counts: [WORK.inProgress.count, WORK.waiting.count],
  }).toEqual({
    inProgress: [
      "manager product",
      "  task split-busy",
      "  agent solo",
      "manager releases",
      "agent loose",
    ],
    waiting: [
      "manager chief",
      "  agent chief-done",
      "manager product",
      "  agent asking",
      "  task asked-busy",
      "manager docs",
      "agent loose-done",
    ],
    counts: [4, 5],
  });
});

it("keys every row apart, a Manager standing in both sections included", () => {
  const keys = [WORK.inProgress, WORK.waiting].flatMap((section) =>
    workRows(section, { ...OPEN, taskOpen: () => true }, undefined).map((row) => row.key),
  );

  expect(new Set(keys).size).toBe(keys.length);
});

it("opens a task to every agent it holds, the settled ones included", () => {
  const rows = workRows(WORK.inProgress, { ...OPEN, taskOpen: () => true }, undefined);

  expect(drawn(rows).slice(1, 4)).toEqual([
    "  task split-busy",
    "    agent split-done",
    "    agent split-busy",
  ]);
});

it("draws nothing under a closed section but the open agent, under its Manager", () => {
  const closed: WorkFolds = {
    ...OPEN,
    sectionOpen: (section: WorkSectionKind) => section !== WORK_SECTION.WAITING,
  };

  expect(workRows(WORK.waiting, closed, undefined)).toEqual([]);
  expect(drawn(workRows(WORK.waiting, closed, "asking"))).toEqual([
    `${WORK_ROW.MANAGER} product`,
    "  agent asking",
  ]);
});

it("walks a Manager standing in both sections once, at its first row", () => {
  const walked = [WORK.inProgress, WORK.waiting].flatMap((section) =>
    workAgentsDrawn(workRows(section, OPEN, undefined)).map(({ id }) => id),
  );

  expect(walked).toEqual([
    "product",
    "split-busy",
    "solo",
    "releases",
    "loose",
    "chief-done",
    "asking",
    "asked-busy",
    "docs",
    "loose-done",
  ]);
});
