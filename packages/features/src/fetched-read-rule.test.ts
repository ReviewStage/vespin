import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  type FetchedBaseline,
  READ_STATE,
  type ReadKinds,
  readStates,
  searchProblems,
  standingProblems,
} from "./fetched-read-rule.js";
import { LIVE_MODE, LIVE_PARAM, liveProcedure, liveRead, liveRows, ORDER } from "./live-read.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";

const hitRows = liveRows({
  row: Schema.Struct({ id: Schema.String }),
  key: "id",
  order: [["id", ORDER.ASC]],
});

const SEARCH = "taskSearch";

const SLOT = "taskFound";

const KINDS: ReadKinds = {
  pool: {},
  search: { TASK_SEARCH: SEARCH },
  heldSlots: { TASK_FOUND: { slot: SLOT, read: SEARCH } },
};

const NO_ROWS: FetchedBaseline = { reads: {} };

const bounded = liveProcedure(
  liveRead({
    name: SEARCH,
    path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
    params: { query: LIVE_PARAM.TEXT },
    mode: LIVE_MODE.SNAPSHOT,
    parts: { hits: hitRows },
    search: { query: "query", maxChars: 200, hits: "hits", limit: 20 },
  }),
);

function problemsOf(
  contract: Parameters<typeof searchProblems>[1],
  kinds: ReadKinds = KINDS,
): readonly string[] {
  const liveReads = [SLOT];

  return [
    ...searchProblems(liveReads, contract, kinds),
    ...standingProblems(readStates(liveReads, contract, kinds), NO_ROWS, {}),
  ];
}

describe("fetched reads accept a search read by its kind", () => {
  it("accepts a bounded search read and its held slot with no allowlist row", () => {
    const contract = { [SEARCH]: bounded };

    expect(readStates([SLOT], contract, KINDS)).toEqual(
      new Map([
        [SLOT, READ_STATE.SEARCH],
        [SEARCH, READ_STATE.SEARCH],
      ]),
    );
    expect(problemsOf(contract)).toEqual([]);
  });

  it("refuses a search read that declares no bounds on its results", () => {
    const unbounded = liveProcedure(
      liveRead({
        name: SEARCH,
        path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
        params: { query: LIVE_PARAM.TEXT },
        mode: LIVE_MODE.SNAPSHOT,
        parts: { hits: hitRows },
      }),
    );

    expect(problemsOf({ [SEARCH]: unbounded })).toEqual([
      expect.stringContaining("declares no search bounds"),
    ]);
  });

  it("refuses a search read whose hits cap is past the ceiling", () => {
    const uncapped = liveProcedure(
      liveRead({
        name: SEARCH,
        path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
        params: { query: LIVE_PARAM.TEXT },
        mode: LIVE_MODE.SNAPSHOT,
        parts: { hits: hitRows },
        search: { query: "query", maxChars: 200, hits: "hits", limit: 10_000 },
      }),
    );

    expect(problemsOf({ [SEARCH]: uncapped })).toEqual([
      expect.stringContaining("caps its hits at 10000"),
    ]);
  });

  it("refuses a search read with no required query text", () => {
    const optional = liveProcedure(
      liveRead({
        name: SEARCH,
        path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
        params: { query: LIVE_PARAM.OPTIONAL_TEXT },
        mode: LIVE_MODE.SNAPSHOT,
        parts: { hits: hitRows },
        search: { query: "query", maxChars: 200, hits: "hits", limit: 20 },
      }),
    );

    expect(problemsOf({ [SEARCH]: optional })).toEqual([
      expect.stringContaining("must be a required text param"),
    ]);
  });

  it("refuses a search read whose input takes a query longer than its bound", () => {
    const unboundedQuery = liveProcedure(
      liveRead({
        name: SEARCH,
        path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
        params: { query: LIVE_PARAM.TEXT },
        query: { query: Schema.String },
        mode: LIVE_MODE.SNAPSHOT,
        parts: { hits: hitRows },
        search: { query: "query", maxChars: 200, hits: "hits", limit: 20 },
      }),
    );

    expect(problemsOf({ [SEARCH]: unboundedQuery })).toEqual([
      expect.stringContaining("refuse a longer one"),
    ]);
  });

  it("refuses search bounds on a read outside the search set", () => {
    const kinds: ReadKinds = { ...KINDS, search: {}, heldSlots: {} };

    expect(problemsOf({ [SEARCH]: bounded }, kinds)).toContainEqual(
      expect.stringContaining("declares search bounds but is not in SEARCH_LIVE_READ"),
    );
  });

  it("refuses a held slot that names a read outside the search set", () => {
    const kinds: ReadKinds = {
      ...KINDS,
      heldSlots: { TASK_FOUND: { slot: SLOT, read: "taskList" } },
    };

    expect(problemsOf({ [SEARCH]: bounded }, kinds)).toEqual([
      expect.stringContaining(`${SLOT} holds taskList, which is no search read`),
    ]);
  });

  it("refuses an allowlist row for a read its kind already accepts", () => {
    const states = readStates([SLOT], { [SEARCH]: bounded }, KINDS);

    expect(standingProblems(states, NO_ROWS, { [SEARCH]: "Search" })).toEqual([
      expect.stringContaining("accepted by its kind"),
    ]);
  });
});
