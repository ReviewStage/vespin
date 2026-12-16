import type { Meta } from "@orpc/contract";
import { Exit, Schema } from "effect";
import {
  getLiveMode,
  getLiveSearch,
  LIVE_MODE,
  LIVE_PARAM,
  type LiveSearchRead,
} from "./live-read.js";
import { SEARCH_LIVE_BOUNDS } from "./live-wire.js";

export const FETCHED_READS_FILE = {
  BASELINE: "fetched-reads.json",
  ALLOWED: "fetched-reads-allowed.json",
} as const;

export const READ_STATE = {
  ...LIVE_MODE,
  FETCHED: "fetched",
  POOL: "pool",
  SEARCH: "search",
} as const;

export type ReadState = (typeof READ_STATE)[keyof typeof READ_STATE];

const ACCEPTED_BY_KIND: ReadonlySet<ReadState> = new Set([
  LIVE_MODE.DELTA,
  LIVE_MODE.CURSOR,
  READ_STATE.POOL,
  READ_STATE.SEARCH,
]);

interface LiveProcedureLike {
  readonly "~orpc": { readonly meta: Meta };
}

export interface ReadKinds {
  readonly pool: Readonly<Record<string, string>>;
  readonly search: Readonly<Record<string, string>>;
  readonly heldSlots: Readonly<Record<string, { readonly slot: string; readonly read: string }>>;
}

export interface FetchedBaseline {
  readonly reads: Readonly<Record<string, { readonly family: string; readonly state: ReadState }>>;
}

function namesOf(set: Readonly<Record<string, string>>): ReadonlySet<string> {
  return new Set(Object.values(set));
}

export function readStates(
  liveReads: readonly string[],
  contract: Readonly<Record<string, LiveProcedureLike>>,
  kinds: ReadKinds,
): ReadonlyMap<string, ReadState> {
  const pool = namesOf(kinds.pool);
  const search = namesOf(kinds.search);
  const slots = new Set(Object.values(kinds.heldSlots).map(({ slot }) => slot));

  const kindOf = (name: string): ReadState | undefined => {
    if (pool.has(name)) return READ_STATE.POOL;

    if (search.has(name) || slots.has(name)) return READ_STATE.SEARCH;

    return undefined;
  };

  const states = new Map<string, ReadState>(
    liveReads.map((name) => [name, kindOf(name) ?? READ_STATE.FETCHED]),
  );

  for (const [name, procedure] of Object.entries(contract)) {
    const mode = getLiveMode(procedure);

    if (mode === undefined) throw new Error(`the live read ${name} declares no mode`);
    states.set(name, kindOf(name) ?? mode);
  }

  return states;
}

type Probe = Readonly<Record<string, string | readonly null[]>>;

function decodes(fields: Readonly<Record<string, Schema.Constraint>>, probe: Probe): boolean {
  const codecs = Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [
      key,
      // SAFETY: a live read's input and rows fields decode with no services, as `liveProcedure` declares them.
      field as Schema.Codec<unknown, unknown>,
    ]),
  );

  return Exit.isSuccess(Schema.decodeUnknownExit(Schema.Struct(codecs))(probe));
}

function isCount(value: number, most: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= most;
}

function queryProblems(name: string, read: LiveSearchRead): readonly string[] {
  const { query, maxChars, param, queryField: field } = read;

  if (param !== LIVE_PARAM.TEXT)
    return [`${name} searches by ${query}, which must be a required text param`];

  if (!isCount(maxChars, SEARCH_LIVE_BOUNDS.MAX_QUERY_CHARS))
    return [
      `${name} bounds its query at ${maxChars} characters, which must be a whole number from 1 to ${SEARCH_LIVE_BOUNDS.MAX_QUERY_CHARS}`,
    ];

  if (field === undefined) return [`${name}'s input takes no ${query}`];
  const asked = { [query]: field };

  const held =
    !decodes(asked, {}) &&
    decodes(asked, { [query]: "" }) &&
    decodes(asked, { [query]: "a".repeat(maxChars) }) &&
    !decodes(asked, { [query]: "a".repeat(maxChars + 1) });

  return held
    ? []
    : [
        `${name}'s input must require ${query}, take any text up to ${maxChars} characters, empty included, and refuse a longer one`,
      ];
}

function hitsProblems(name: string, read: LiveSearchRead): readonly string[] {
  const { hits, limit, hitsField: field } = read;

  if (!isCount(limit, SEARCH_LIVE_BOUNDS.MAX_HITS))
    return [
      `${name} caps its hits at ${limit}, which must be a whole number from 1 to ${SEARCH_LIVE_BOUNDS.MAX_HITS}`,
    ];

  if (field === undefined) return [`${name} finds its hits in ${hits}, which is no part`];
  const rows = { [hits]: field };

  const held =
    decodes(rows, { [hits]: Array.from({ length: limit }, () => null) }) &&
    !decodes(rows, { [hits]: Array.from({ length: limit + 1 }, () => null) });

  return held ? [] : [`${name}'s ${hits} rows must refuse more than its ${limit} hits`];
}

export function searchProblems(
  liveReads: readonly string[],
  contract: Readonly<Record<string, LiveProcedureLike>>,
  kinds: ReadKinds,
): readonly string[] {
  const search = namesOf(kinds.search);
  const problems: string[] = [];

  for (const name of search) {
    const procedure = contract[name];

    if (procedure === undefined) {
      problems.push(`${name} is in SEARCH_LIVE_READ but is no live read of the contract`);
      continue;
    }

    const read = getLiveSearch(procedure);

    if (read === undefined) {
      problems.push(
        `${name} is in SEARCH_LIVE_READ but declares no search bounds; give its liveRead a search with its query, maxChars, hits, and limit`,
      );
      continue;
    }

    problems.push(...queryProblems(name, read), ...hitsProblems(name, read));
  }

  for (const [name, procedure] of Object.entries(contract)) {
    if (!search.has(name) && getLiveSearch(procedure) !== undefined)
      problems.push(`${name} declares search bounds but is not in SEARCH_LIVE_READ`);
  }

  const reads = new Set(liveReads);

  for (const { slot, read } of Object.values(kinds.heldSlots)) {
    if (!reads.has(slot)) problems.push(`${slot} is a held search slot but no live read`);

    if (!search.has(read))
      problems.push(`${slot} holds ${read}, which is no search read in SEARCH_LIVE_READ`);
  }

  return problems;
}

export function standingProblems(
  states: ReadonlyMap<string, ReadState>,
  baseline: FetchedBaseline,
  allowed: Readonly<Record<string, string>>,
): readonly string[] {
  const { BASELINE, ALLOWED } = FETCHED_READS_FILE;
  const problems: string[] = [];

  for (const [name, state] of states) {
    const row = baseline.reads[name];

    if (row !== undefined && allowed[name] !== undefined) {
      problems.push(`${name} is on both ${BASELINE} and ${ALLOWED}; keep it on one`);
    } else if (row !== undefined && row.state !== state) {
      problems.push(
        `${name} is now ${state}, where ${BASELINE} holds it as ${row.state}; delete its row once it is a DELTA or CURSOR read into a stored kind`,
      );
    } else if (allowed[name] !== undefined && ACCEPTED_BY_KIND.has(state)) {
      problems.push(
        `${name} is a ${state} read, accepted by its kind; delete its row in ${ALLOWED}`,
      );
    } else if (row === undefined && allowed[name] === undefined && !ACCEPTED_BY_KIND.has(state)) {
      problems.push(
        `${name} is a ${state} read; make it a DELTA or CURSOR read into a stored kind, a pool read in POOL_LIVE_READ, or a bounded search in SEARCH_LIVE_READ. ${ALLOWED} only shrinks: if it truly can be none of them, raise it in review rather than add it there`,
      );
    }
  }

  for (const name of [...Object.keys(baseline.reads), ...Object.keys(allowed)]) {
    if (!states.has(name)) problems.push(`${name} is no live read; delete its row`);
  }

  return problems;
}
