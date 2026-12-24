import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { onFontsSettled } from "../../fonts-settled.js";
import { BREADCRUMB_SHOWN, type Crumb } from "./crumb.js";

const FOLDED_CRUMB: Crumb = { label: "…", fixed: true };

interface DrawnCrumb {
  readonly key: string;
  readonly crumb: Crumb;
  readonly legible: boolean;
  readonly whole: boolean;
  readonly folded: boolean;
}

interface FoldRoom {
  readonly least: number;
  readonly middle: number;
  readonly most: number;
}

function foldable(crumb: Crumb | undefined): boolean {
  return (
    crumb !== undefined &&
    crumb.icon === undefined &&
    crumb.kept !== true &&
    crumb.shown !== false &&
    (crumb.shownAt ?? BREADCRUMB_SHOWN.ALWAYS) === BREADCRUMB_SHOWN.ALWAYS
  );
}

function foldRoom(crumbs: readonly Crumb[], maxItems: number): FoldRoom {
  const last = crumbs.findLastIndex((crumb) => crumb.shown !== false);
  const stop = crumbs.findIndex((crumb, at) => at > 0 && (at >= last || !foldable(crumb)));
  const middle = Math.max(stop - 1, 0);
  const shown = crumbs.filter((crumb) => crumb.shown !== false).length;

  return {
    least: Math.min(Math.max(shown - maxItems, 0), middle),
    middle,
    most: last > 0 && foldable(crumbs[0]) ? middle + 1 : middle,
  };
}

function legible(crumb: Crumb): boolean {
  return crumb.icon === undefined && (crumb.popup === undefined || crumb.kept !== true);
}

function drawnCrumbs(
  crumbs: readonly Crumb[],
  from: number,
  count: number,
  most: number,
): readonly DrawnCrumb[] {
  const drawn: DrawnCrumb[] = crumbs.map((crumb, at) => {
    const words = legible(crumb);

    return {
      key: String(at),
      crumb,
      legible: words,
      whole: words && count < most,
      folded: false,
    };
  });

  if (count === 0) return drawn;

  return drawn.toSpliced(from, count, {
    key: "folded",
    crumb: FOLDED_CRUMB,
    legible: false,
    whole: false,
    folded: true,
  });
}

function signature(crumbs: readonly Crumb[], least: number): string {
  return JSON.stringify([least, crumbs.map((crumb) => [crumb.label, crumb.shown !== false])]);
}

function widthsOf(nav: HTMLElement): readonly number[] {
  const widths: number[] = [];

  for (let room = nav.parentElement; room !== null; room = room.parentElement) {
    widths.push(room.clientWidth);
  }

  const list = nav.querySelector("ol");

  if (list === null) return widths;
  widths.push(list.clientWidth, list.scrollWidth);

  for (const crumb of list.children) {
    widths.push(crumb.clientWidth, crumb.querySelector(".ui-breadcrumb-label")?.scrollWidth ?? 0);
  }

  return widths;
}

function sameWidths(one: readonly number[], other: readonly number[]): boolean {
  return one.length === other.length && one.every((width, at) => width === other[at]);
}

function watchCrumbs(observer: ResizeObserver, list: Element, watched: Set<Element>): void {
  const drawn = new Set([list, ...list.children]);

  for (const each of watched) if (!drawn.has(each)) observer.unobserve(each);

  for (const each of drawn) if (!watched.has(each)) observer.observe(each);
  watched.clear();

  for (const each of drawn) watched.add(each);
}

export function useCrumbFold(
  crumbs: readonly Crumb[],
  maxItems: number,
): [
  (nav: HTMLElement | null) => (() => void) | undefined,
  readonly DrawnCrumb[],
  readonly Crumb[],
] {
  const { least, middle, most } = foldRoom(crumbs, maxItems);
  const key = signature(crumbs, least);
  const [state, setState] = useState({ key, count: least });
  const count = state.key === key ? Math.max(state.count, least) : least;
  const from = count > middle ? 0 : 1;
  const bar = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const watched = useRef(new Set<Element>());
  const settled = useRef<readonly number[] | undefined>(undefined);

  const settledFor = useRef<{ readonly key: string; readonly count: number } | undefined>(
    undefined,
  );

  const latest = useRef(key);
  latest.current = key;

  const attach = useCallback((nav: HTMLElement | null): (() => void) | undefined => {
    if (nav === null || typeof ResizeObserver === "undefined") return undefined;
    bar.current = nav;

    const remeasure = () => {
      const was = settled.current;

      if (was === undefined || sameWidths(was, widthsOf(nav))) return;
      settled.current = undefined;
      setState({ key: latest.current, count: 0 });
    };

    const resized = new ResizeObserver(remeasure);
    observer.current = resized;

    for (let room = nav.parentElement; room !== null; room = room.parentElement) {
      resized.observe(room);
    }

    const stopFonts = onFontsSettled(remeasure);

    return () => {
      bar.current = null;
      observer.current = null;
      watched.current.clear();
      resized.disconnect();
      stopFonts();
    };
  }, []);

  useLayoutEffect(() => {
    const nav = bar.current;
    const list = nav?.querySelector("ol");

    if (nav === null || nav === undefined || list === null || list === undefined) return;

    if (observer.current !== null) watchCrumbs(observer.current, list, watched.current);
    const was = settled.current;
    const last = settledFor.current;

    if (was !== undefined && last?.key === key && last.count === count) return;

    if (count > 0 && was !== undefined && !sameWidths(was, widthsOf(nav))) {
      settled.current = undefined;
      setState({ key, count: 0 });

      return;
    }

    if (count < most && list.scrollWidth > list.clientWidth) {
      settled.current = undefined;
      setState({ key, count: count + 1 });

      return;
    }

    settled.current = widthsOf(nav);
    settledFor.current = { key, count };
  });

  return [attach, drawnCrumbs(crumbs, from, count, most), crumbs.slice(from, from + count)];
}
