import { VIRTUAL_ROW_KEY_ATTRIBUTE, type VirtualRowsHandle } from "@repo/ui/virtual-rows";
import { type RefObject, useEffect, useState } from "react";
import { type FindSource, type FindStep, type FindTally, useFindSource } from "./find-in-tab.js";
import {
  FIND_DETAILS_LEFT_OUT,
  findRanges,
  NO_PAINTING,
  rectOf,
  releaseFolds,
  repaint,
  reveal,
  selectedWords,
  watchText,
} from "./find-matches.js";

export type FindRowsHandle = Pick<VirtualRowsHandle, "bringIn" | "rowElement" | "drawnKeys">;

export interface FindRow {
  readonly key: string;
  readonly words: string;
  readonly details?: string | undefined;
}

const OUTSIDE = {
  BEFORE: "before",
  AFTER: "after",
} as const;

type Outside = (typeof OUTSIDE)[keyof typeof OUTSIDE];

interface RowMatch {
  readonly row: string | Outside;
  readonly outside: boolean;
  readonly nth: number;
}

interface Grouped {
  readonly before: StaticRange[];
  readonly rows: Map<string, StaticRange[]>;
  readonly after: StaticRange[];
}

function noRanges(): Grouped {
  return { before: [], rows: new Map(), after: [] };
}

const NO_TALLY: FindTally = { count: 0, at: -1 };

interface DrawnCount {
  readonly count: number;
  readonly of: FindRow;
}

function sameWords(a: FindRow, b: FindRow): boolean {
  return a.words === b.words && a.details === b.details;
}

const PATTERN_SYNTAX = /[.*+?^${}()|[\]\\/]/g;

function countIn(words: string, query: string): number {
  const pattern = new RegExp(query.replace(PATTERN_SYNTAX, "\\$&"), "giu");
  let count = 0;

  for (const _match of words.matchAll(pattern)) count += 1;

  return count;
}

function parentAcross(node: Node): Element | null {
  if (node.parentElement !== null) return node.parentElement;
  const root = node.getRootNode();

  return root instanceof ShadowRoot ? root.host : null;
}

function rowOf(range: StaticRange): Element | undefined {
  const start = range.startContainer;

  for (
    let at: Element | null = start instanceof Element ? start : parentAcross(start);
    at !== null;
    at = parentAcross(at)
  ) {
    if (at.hasAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE)) return at;
  }

  return undefined;
}

function lightOf(range: StaticRange): Node {
  let at: Node = range.startContainer;

  for (let root = at.getRootNode(); root instanceof ShadowRoot; root = at.getRootNode()) {
    at = root.host;
  }

  return at;
}

function byRow(ranges: readonly StaticRange[], first: HTMLElement | undefined): Grouped {
  const grouped = noRanges();

  for (const range of ranges) {
    const row = rowOf(range)?.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE);

    if (row !== undefined && row !== null) {
      const held = grouped.rows.get(row);

      if (held === undefined) grouped.rows.set(row, [range]);
      else held.push(range);
    } else if (
      first !== undefined &&
      (first.compareDocumentPosition(lightOf(range)) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
    ) {
      grouped.before.push(range);
    } else {
      grouped.after.push(range);
    }
  }

  return grouped;
}

function rangesOf(grouped: Grouped, match: RowMatch): readonly StaticRange[] | undefined {
  if (!match.outside) return grouped.rows.get(match.row);

  return match.row === OUTSIDE.BEFORE ? grouped.before : grouped.after;
}

function sameMatch(a: RowMatch | undefined, b: RowMatch): boolean {
  return a !== undefined && a.row === b.row && a.outside === b.outside && a.nth === b.nth;
}

function matchesAt(row: string | Outside, outside: boolean, count: number): RowMatch[] {
  return Array.from({ length: count }, (_, nth) => ({ row, outside, nth }));
}

export function useVirtualFind(input: {
  root: RefObject<HTMLElement | null>;
  rows: readonly FindRow[];
  handle: RefObject<FindRowsHandle | null>;
  findable: boolean;
  details?: boolean | undefined;
}): void {
  const { root, handle } = input;
  const [latestRows] = useState(() => ({ current: input.rows }));
  latestRows.current = input.rows;

  const [find] = useState(() => {
    const matches: RowMatch[] = [];

    const state = {
      query: "",
      matches,
      at: -1,
      details: true,
      left: 0,
      folds: new Set<HTMLDetailsElement>(),
      painting: NO_PAINTING,
      pending: false,
      drawn: new Map<string, DrawnCount>(),
      listeners: new Set<(tally: FindTally) => void>(),
    };

    let unwatch: (() => void) | undefined;

    const tell = () => {
      const tally = { count: state.matches.length, at: state.at, left: state.left };

      for (const listener of state.listeners) listener(tally);
    };

    const readMatches = (grouped: Grouped): RowMatch[] => {
      const rows = new Map(latestRows.current.map((row) => [row.key, row]));

      for (const key of handle.current?.drawnKeys() ?? []) {
        const of = rows.get(key);

        if (of !== undefined)
          state.drawn.set(key, { count: grouped.rows.get(key)?.length ?? 0, of });
      }

      const matches = matchesAt(OUTSIDE.BEFORE, true, grouped.before.length);
      let left = 0;

      for (const row of latestRows.current) {
        const details = row.details === undefined ? 0 : countIn(row.details, state.query);

        if (!state.details) left += details;
        const words = countIn(row.words, state.query) + (state.details ? details : 0);
        const drawn = state.drawn.get(row.key);
        const count = drawn !== undefined && sameWords(drawn.of, row) ? drawn.count : words;
        matches.push(...matchesAt(row.key, false, count));
      }

      state.left = left;
      matches.push(...matchesAt(OUTSIDE.AFTER, true, grouped.after.length));

      return matches;
    };

    const paint = (grouped: Grouped) => {
      const box = root.current;
      const match = state.matches[state.at];
      const ranges = [...grouped.before, ...[...grouped.rows.values()].flat(), ...grouped.after];
      const current = match === undefined ? undefined : rangesOf(grouped, match)?.[match.nth];
      const next = { ranges, at: current === undefined ? -1 : ranges.indexOf(current) };
      repaint(state.painting, next);
      state.painting = next;

      if (state.matches.length === 0) releaseFolds(state.folds);

      if (state.pending && current !== undefined && box !== null) {
        state.pending = false;
        reveal(current, box, state.folds);
      }
    };

    const drawnRanges = (): Grouped => {
      const box = root.current;

      if (box === null || state.query.length === 0) return noRanges();
      const run = handle.current;
      const first = run?.rowElement(run.drawnKeys()[0] ?? "");
      const leftOut = state.details ? undefined : FIND_DETAILS_LEFT_OUT;

      return byRow(findRanges(box, state.query, leftOut), first);
    };

    const go = () => {
      tell();
      const match = state.matches[state.at];
      state.pending = match !== undefined;
      const grouped = drawnRanges();

      if (match !== undefined && !match.outside && !grouped.rows.has(match.row)) {
        handle.current?.bringIn(match.row);
      }

      paint(grouped);
    };

    const startAt = (grouped: Grouped): number => {
      if (state.matches.length === 0) return -1;
      const top = root.current?.getBoundingClientRect().top ?? 0;

      const places: [RowMatch["row"], boolean, readonly StaticRange[]][] = [
        [OUTSIDE.BEFORE, true, grouped.before],
        ...[...grouped.rows].map(([row, ranges]): [string, boolean, StaticRange[]] => [
          row,
          false,
          ranges,
        ]),
        [OUTSIDE.AFTER, true, grouped.after],
      ];

      for (const [row, outside, ranges] of places) {
        const nth = ranges.findIndex((range) => rectOf(range).bottom >= top);

        if (nth === -1) continue;
        const at = state.matches.findIndex((match) => sameMatch(match, { row, outside, nth }));

        if (at !== -1) return at;
      }

      const order = new Map(latestRows.current.map((row, at) => [row.key, at]));
      const from = order.get(handle.current?.drawnKeys()[0] ?? "") ?? -1;

      const after = state.matches.findIndex((match) =>
        match.outside ? match.row === OUTSIDE.AFTER : (order.get(match.row) ?? -1) >= from,
      );

      return Math.max(0, after);
    };

    const refresh = () => {
      if (state.query.length === 0) return;
      const was = state.matches[state.at];
      const grouped = drawnRanges();
      state.matches = readMatches(grouped);

      const kept =
        was === undefined ? -1 : state.matches.findIndex((match) => sameMatch(was, match));

      const fallback = state.matches.findLastIndex(
        (match) => match.row === was?.row && match.outside === was.outside,
      );

      state.at =
        kept !== -1
          ? kept
          : fallback !== -1
            ? fallback
            : Math.min(state.at, state.matches.length - 1);
      tell();
      paint(grouped);
    };

    const search = (query: string) => {
      state.query = query;
      state.drawn.clear();
      unwatch?.();
      const box = root.current;
      unwatch = box === null ? undefined : watchText(box, refresh);
      const grouped = drawnRanges();
      state.matches = readMatches(grouped);
      state.at = startAt(grouped);
      go();
    };

    const source: FindSource = {
      search,
      step: (query: string, step: FindStep) => {
        if (query !== state.query) return search(query);
        const count = state.matches.length;

        if (count === 0) return tell();
        state.at = (state.at + step + count) % count;
        go();
      },
      clear: () => {
        repaint(state.painting, NO_PAINTING);
        state.painting = NO_PAINTING;
        state.query = "";
        state.matches = [];
        state.at = -1;
        state.left = 0;
        state.pending = false;
        state.drawn.clear();
        unwatch?.();
        unwatch = undefined;

        for (const listener of state.listeners) listener(NO_TALLY);
      },
      onTally: (listener) => {
        state.listeners.add(listener);

        return () => state.listeners.delete(listener);
      },
      selection: () => (root.current === null ? undefined : selectedWords(root.current)),
    };

    const scope = (details: boolean) => {
      if (state.details === details) return;
      state.details = details;

      if (state.query.length > 0) search(state.query);
    };

    return { source, refresh, scope };
  });

  useFindSource(input.findable ? find.source : undefined);
  useEffect(() => find.source.clear, [find]);
  useEffect(() => find.refresh(), [find, input.rows]);
  const details = input.details ?? true;
  useEffect(() => find.scope(details), [find, details]);
}
