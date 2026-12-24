import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { getTestDB } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import {
  type AnswerReach,
  answers,
  answersWhere,
  type GitHubReached,
  REACHED_ROW,
  sharedAbroad,
  writesSide,
} from "./answer-reach.js";

const OWN_AGENT = randomUUID();
const OWN_TASK = randomUUID();
const OTHER = randomUUID();

const REACH: AnswerReach = {
  ownAgentId: OWN_AGENT,
  ownTaskId: OWN_TASK,
  scope: { ownerId: "owner", repository: "acme/web" },
  soleReader: undefined,
  seesPrivate: false,
  onPrivateSide: false,
  privateManagerId: null,
};

const ON_APP: AnswerReach = {
  ownAgentId: OWN_AGENT,
  ownTaskId: null,
  scope: undefined,
  soleReader: undefined,
  seesPrivate: false,
  onPrivateSide: false,
  privateManagerId: null,
};

const OWNER_ALONE: AnswerReach = { ...ON_APP, soleReader: "owner", seesPrivate: true };

const SIDE = randomUUID();
const OTHER_SIDE = randomUUID();

const PRIVATE: AnswerReach = { ...ON_APP, onPrivateSide: true, privateManagerId: SIDE };
const ORPHAN: AnswerReach = { ...ON_APP, onPrivateSide: true };

const theirs = (ownerId: string | null, repository: string | null): GitHubReached => ({
  kind: REACHED_ROW.TASK,
  id: OTHER,
  githubAccess: GITHUB_ACCESS.TOKEN,
  ownerId,
  repository,
  isPrivate: false,
  privateManagerId: null,
});

const onApp = (kind: GitHubReached["kind"], id: string): GitHubReached => ({
  kind,
  id,
  githubAccess: GITHUB_ACCESS.APP,
  ownerId: "owner",
  repository: null,
  isPrivate: true,
  privateManagerId: null,
});

const under = (privateManagerId: string | null): GitHubReached => ({
  ...onApp(REACHED_ROW.TASK, OTHER),
  isPrivate: privateManagerId !== null,
  privateManagerId,
});

const CASES: ReadonlyArray<readonly [string, AnswerReach, GitHubReached, boolean]> = [
  [
    "a row on the App",
    ON_APP,
    {
      kind: REACHED_ROW.TASK,
      id: OTHER,
      githubAccess: GITHUB_ACCESS.APP,
      ownerId: null,
      repository: null,
      isPrivate: false,
      privateManagerId: null,
    },
    true,
  ],
  ["its own private agent", REACH, onApp(REACHED_ROW.AGENT, OWN_AGENT), true],
  ["its own private task", REACH, onApp(REACHED_ROW.TASK, OWN_TASK), true],
  ["another private agent of its owner's", REACH, onApp(REACHED_ROW.AGENT, OTHER), false],
  ["a private Manager's task, to a Chief of Staff", OWNER_ALONE, under(SIDE), true],
  ["a private Manager's task, shared abroad", sharedAbroad(OWNER_ALONE), under(SIDE), false],
  ["its own private Manager's task", PRIVATE, under(SIDE), true],
  ["another private Manager's task", PRIVATE, under(OTHER_SIDE), false],
  ["a public task, to a private Manager", PRIVATE, under(null), true],
  ["an orphaned private task, to an orphan", ORPHAN, onApp(REACHED_ROW.TASK, OTHER), false],
  [
    "a private task on its own token scope",
    REACH,
    { ...theirs("owner", "acme/web"), isPrivate: true },
    false,
  ],
  [
    "its own agent",
    REACH,
    { ...theirs("someone", "acme/other"), kind: REACHED_ROW.AGENT, id: OWN_AGENT },
    true,
  ],
  ["its own task", REACH, { ...theirs("someone", "acme/other"), id: OWN_TASK }, true],
  [
    "a task under its own agent's id",
    REACH,
    { ...theirs("someone", "acme/other"), id: OWN_AGENT },
    false,
  ],
  [
    "an agent under its own task's id",
    REACH,
    { ...theirs("someone", "acme/other"), kind: REACHED_ROW.AGENT, id: OWN_TASK },
    false,
  ],
  ["the same owner's repository, in any case", REACH, theirs("owner", "Acme/Web"), true],
  ["the same owner's other repository", REACH, theirs("owner", "acme/other"), false],
  ["another owner's same repository", REACH, theirs("someone", "acme/web"), false],
  ["a row with no owner", REACH, theirs(null, "acme/web"), false],
  ["a token row, to a reach on the App", ON_APP, theirs("owner", "acme/web"), false],
  [
    "its sole reader's token row in any repository",
    OWNER_ALONE,
    theirs("owner", "acme/other"),
    true,
  ],
  [
    "another member's token row, to its sole reader",
    OWNER_ALONE,
    theirs("someone", "acme/web"),
    false,
  ],
];

const answeredInSql = (reach: AnswerReach, row: GitHubReached) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const condition = answersWhere(reach, {
      kind: row.kind,
      id: sql`${row.id}::text`,
      githubAccess: sql`${row.githubAccess}::text`,
      ownerId: sql`${row.ownerId}::text`,
      repository: sql`${row.repository}::text`,
      isPrivate: sql`${row.isPrivate}::boolean`,
      privateManagerId: sql`${row.privateManagerId}::text`,
    });

    const [answered] = yield* db
      .select({ answers: sql<boolean>`(${condition}) is true` })
      .from(sql`(values (1)) as one`);

    return answered?.answers;
  });

it.layer(getTestDB())("answer reach", (it) => {
  it.effect.each(CASES)("answers %s alike in TypeScript and in SQL", ([, reach, row, expected]) =>
    Effect.gen(function* () {
      assert.equal(answers(reach, row), expected);
      assert.equal(yield* answeredInSql(reach, row), expected);
    }),
  );

  it.each([
    ["a public agent on a public task", ON_APP, under(null), true],
    ["a public agent on a private task", ON_APP, under(SIDE), false],
    ["a private agent on a public task", PRIVATE, under(null), false],
    ["a private agent on its own Manager's task", PRIVATE, under(SIDE), true],
    ["a private agent on another private Manager's task", PRIVATE, under(OTHER_SIDE), false],
    ["an orphan on a public task", ORPHAN, under(null), false],
    ["a Chief of Staff on a public task", OWNER_ALONE, under(null), true],
    ["a Chief of Staff on a private task", OWNER_ALONE, under(SIDE), true],
  ] as const)("writes %s only on its own side", (_name, reach, row, expected) => {
    assert.equal(writesSide(reach, row), expected);
  });
});
