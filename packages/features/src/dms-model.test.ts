import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent, MANAGER_ROLE } from "./agent-wire.js";
import { type DmRow, dmsOf, dmsShown } from "./dms-model.js";

const READER = { userId: "user-ada", name: "Ada Lovelace" };

const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" };

const NOT_STAGED = { watched: undefined, staged: false };

function listed(title: string, at: number, rest: Partial<ListedAgent>): ListedAgent {
  return {
    id: `agent-${title}`,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: at,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace-1",
    repository: null,
    startedBy: READER,
    ...rest,
  };
}

const MANAGER = { kind: AGENT_KIND.MANAGER } as const;

const CHIEF = listed("chief", 1, {
  ...MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  saidAt: 90,
  readThrough: 85,
});

const RELEASE = listed("release", 2, { ...MANAGER, saidAt: 50, readThrough: 60 });

const DOCS = listed("docs", 3, { ...MANAGER, saidAt: 80, readThrough: 70 });

const LEDGER = listed("ledger", 40, { taskId: "task-ledger", messagedAt: 40 });

const INVITES = listed("invites", 70, {
  taskId: "task-invites",
  startedBy: TEAMMATE,
  startedByAgentId: RELEASE.id,
  worksFor: [READER.userId],
  messagedAt: 70,
});

const AGENTS = [
  CHIEF,
  RELEASE,
  DOCS,
  LEDGER,
  INVITES,
  listed("unmessaged own", 94, { taskId: "task-ledger" }),
  listed("unmessaged under release", 93, {
    taskId: "task-invites",
    startedByAgentId: RELEASE.id,
    worksFor: [READER.userId],
  }),
  listed("teammate's", 95, { taskId: "task-ledger", startedBy: TEAMMATE }),
  listed("asked by a teammate", 96, { worksFor: [TEAMMATE.userId] }),
  listed("archived", 97, { archivedAt: 98, messagedAt: 97 }),
];

function dms(
  needsYou: ReadonlyMap<string, number>,
  overrides: {
    readonly chief?: ListedAgent;
    readonly agents?: readonly ListedAgent[];
    readonly managers?: readonly ListedAgent[];
  } = {},
) {
  return dmsOf({
    agents: overrides.agents ?? AGENTS,
    managers: overrides.managers ?? [RELEASE, DOCS],
    chief: overrides.chief ?? CHIEF,
    taskManagers: new Map(),
    needsYou,
    taskById: new Map([
      ["task-ledger", { id: "task-ledger", changedSinceRead: false }],
      ["task-invites", { id: "task-invites", changedSinceRead: false }],
    ]),
    place: NOT_STAGED,
  });
}

function titles(rows: readonly DmRow[]): readonly string[] {
  return rows.map((row) =>
    [row.agent.title, ...row.nested.map((nested) => nested.agent.title)].join(" > "),
  );
}

it("stands the Chief apart, then Managers and only the agents the reader messaged, newest message first", () => {
  const listedDms = dms(new Map());

  expect({
    chief: listedDms.chief?.agent.title,
    rows: titles(listedDms.rows),
  }).toEqual({ chief: "chief", rows: ["docs", "release > invites", "ledger"] });
});

it("moves a Manager up when the reader messages it more recently than any Manager spoke", () => {
  const releaseMessaged = { ...RELEASE, messagedAt: 95 };
  const silentMessaged = listed("silent", 4, { ...MANAGER, messagedAt: 85 });

  const listedDms = dms(new Map(), {
    agents: [CHIEF, releaseMessaged, DOCS, silentMessaged, LEDGER, INVITES],
    managers: [releaseMessaged, DOCS, silentMessaged],
  });

  expect(titles(listedDms.rows)).toEqual(["release > invites", "silent", "docs", "ledger"]);
});

it("counts the Chief and each row that is unread or waits on the reader", () => {
  const counted = dms(new Map([[LEDGER.id, 2]]));

  expect({
    unread: counted.rows.filter((row) => row.unread).map((row) => row.agent.title),
    ledgerNeedsYou: counted.rows.find((row) => row.agent.id === LEDGER.id)?.needsYou,
    unreadCount: counted.unreadCount,
  }).toEqual({ unread: ["docs", "ledger"], ledgerNeedsYou: 2, unreadCount: 3 });
});

it("keeps the Chief first, even read, and only the unread rows and the Managers over them when showing unread alone", () => {
  const shown = dmsShown(
    dms(
      new Map([
        [LEDGER.id, 2],
        [INVITES.id, 1],
      ]),
      { chief: { ...CHIEF, readThrough: 95 } },
    ),
    true,
  );

  expect(titles(shown)).toEqual(["chief", "docs", "release > invites", "ledger"]);
});
