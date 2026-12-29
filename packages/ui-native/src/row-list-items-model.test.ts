import { createElement, Fragment, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type ListedSection,
  ROW_LIST_ITEM,
  type RowListItem,
  rowListItems,
} from "./row-list-items-model.js";

const NOTHING = () => null;

function Section(_props: ListedSection) {
  return null;
}

function Run(_props: {
  readonly data: readonly string[];
  readonly keyOf: (item: string) => string;
  readonly children: (item: string) => ReactElement;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
}) {
  return null;
}

function Parted(_props: { readonly children?: ReactNode }) {
  return null;
}

function Home(_props: { readonly children?: ReactNode }) {
  return null;
}

const PARTS = { section: Section, run: Run, parted: Parted, home: Home };

const items = (
  children: ReactNode,
  foldedOf: (key: string, props: ListedSection) => boolean = (_key, props) => props.folded === true,
) => rowListItems(children, PARTS, foldedOf, () => false);

const row = (name: string) => createElement(NOTHING, { key: name });

const run = (data: readonly string[], draw = row, onAtEnd?: (atEnd: boolean) => void) =>
  createElement(Run, {
    key: "run",
    data,
    keyOf: (item: string) => item,
    onAtEnd,
    // oxlint-disable-next-line react/no-children-prop -- a run's child is a function, which JSX in a .ts test cannot write.
    children: draw,
  });

const kinds = (list: readonly RowListItem<ListedSection>[]) => list.map(({ kind }) => kind);

describe("rowListItems", () => {
  it("lays a section out as its head, its rows, and its foot, marking the rows' ends", () => {
    const list = items(
      createElement(Section, { title: "Tasks", footer: "Note" }, row("a"), run(["b", "c"])),
    );

    expect(kinds(list)).toEqual(["head", "row", "row", "row", "foot"]);
    expect(list.slice(1, 4).map(({ first, last }) => [first, last])).toEqual([
      [true, false],
      [false, false],
      [false, true],
    ]);
  });

  it("draws a run's row only when the list asks for it", () => {
    const draw = vi.fn(row);
    const list = items(run(["a", "b"], draw));

    expect(draw).not.toHaveBeenCalled();
    list[1]?.draw();
    expect(draw.mock.calls).toEqual([["b"]]);
  });

  it("drops a folded section's rows and keeps its head", () => {
    const list = items(createElement(Section, { title: "Tasks", folded: true }, run(["a"])));

    expect(kinds(list)).toEqual(["head"]);
    expect(list[0]?.folded).toBe(true);
  });

  it("asks for a section's fold by a key that holds as sections before it come and go", () => {
    const asked = (nodes: ReactNode) => {
      const keys: string[] = [];
      items(nodes, (key) => {
        keys.push(key);

        return false;
      });

      return keys;
    };

    const kept = createElement(Section, { key: "kept", title: "Kept" });
    const other = createElement(Section, { key: "other", title: "Other" });

    expect(asked([other, kept])[1]).toBe(asked([kept])[0]);
  });

  it("sees through fragments, and parts every section past the first of its own run", () => {
    const list = items(
      createElement(
        Parted,
        null,
        createElement(Fragment, null, createElement(Section, { title: "One" })),
        null,
        createElement(Section, { title: "Two" }),
        createElement(Parted, null, createElement(Section, { title: "Three" })),
      ),
    );

    expect(list.map(({ section, parted }) => [section?.props.title, parted])).toEqual([
      ["One", false],
      ["Two", true],
      ["Three", false],
    ]);
  });

  it("opens a gap over the headed sections that take one", () => {
    const list = rowListItems(
      [
        createElement(Section, { key: "one", title: "One" }, row("a")),
        createElement(Section, { key: "two", title: "Two" }),
        createElement(Section, { key: "bare" }, row("b")),
      ],
      PARTS,
      () => false,
      ({ title }) => title !== "Two",
    );

    expect(list.map(({ kind }) => kind)).toEqual([
      ROW_LIST_ITEM.GAP,
      ROW_LIST_ITEM.HEAD,
      ROW_LIST_ITEM.ROW,
      ROW_LIST_ITEM.HEAD,
      ROW_LIST_ITEM.ROW,
    ]);
  });

  it("keeps the home look on every row within home sections", () => {
    const list = items([
      createElement(Home, { key: "home" }, createElement(Section, { title: "Agents" }, row("a"))),
      row("after"),
    ]);

    expect(list.map(({ home }) => home)).toEqual([true, true, false]);
  });

  it("gives the same row in two sections two keys", () => {
    const list = items([
      createElement(Section, { key: "unread" }, run(["a"])),
      createElement(Section, { key: "all" }, run(["a"])),
    ]);

    expect(new Set(list.map(({ key }) => key)).size).toBe(2);
  });

  it("hands the end of a run to its last row alone", () => {
    const atEnd = vi.fn();
    const list = items(run(["a", "b"], row, atEnd));

    expect(list.map(({ onAtEnd }) => onAtEnd)).toEqual([undefined, atEnd]);
  });

  it("pools a run's rows with each other, and keeps every other row in a pool of its own", () => {
    const list = items(createElement(Section, { title: "Tasks" }, row("a"), run(["b", "c"])));
    const pools = list.map(({ pool }) => pool);

    expect(pools[2]).toBe(pools[3]);
    expect(new Set(pools).size).toBe(3);
  });
});
