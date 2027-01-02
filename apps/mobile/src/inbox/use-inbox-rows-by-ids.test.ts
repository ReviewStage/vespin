import { inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import type { InboxRowsSource, PlacedInboxRow } from "@repo/host/inbox-rows";
import { act, createElement, useLayoutEffect } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { InboxRowsContext } from "../host/inbox-rows-context.js";
import { useInboxRowsByIds, useInboxRowsPlace } from "./inbox-rows.js";

function row(id: string): PlacedInboxRow {
  return {
    ...inboxRowOf({
      id,
      agentId: "agent",
      key: id,
      revision: 1,
      version: 1,
      title: id,
      needsReply: true,
      status: INBOX_STATUS.OPEN,
      postedAt: 1,
      updatedAt: 1,
    }),
    taskId: null,
  };
}

it("reads only requested Inbox rows, updating missing rows when they arrive", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const draft = row("draft");
  const unsent = row("unsent");
  const unrelated = row("unrelated");
  const rows = new Map([draft, unrelated].map((row) => [row.id, row]));
  const lookedUp = new Set<string>();
  let moved: (() => void) | undefined;

  const source: InboxRowsSource = {
    standing: () => undefined,
    whole: () => undefined,
    messages: () => undefined,
    moves: () => 0,
    threadsSaying: async () => new Map(),
    wordsMoved: () => () => undefined,
    row: (id: string) => {
      lookedUp.add(id);

      return rows.get(id);
    },
    watch: (heard: () => void) => {
      moved = heard;

      return () => {
        moved = undefined;
      };
    },
  };

  let shown: readonly PlacedInboxRow[] | undefined;
  let mounted: ReactTestRenderer | undefined;

  function Reader({ ids }: { readonly ids: readonly string[] | undefined }) {
    shown = useInboxRowsByIds(ids);

    return null;
  }

  function reading(ids?: readonly string[]) {
    return createElement(InboxRowsContext, { value: source }, createElement(Reader, { ids }));
  }

  try {
    await act(async () => {
      mounted = create(reading());
    });
    expect(shown).toBeUndefined();
    expect(lookedUp).toEqual(new Set());

    await act(async () => mounted?.update(reading(["draft", "unsent"])));
    expect(shown).toEqual([draft]);

    await act(async () => {
      rows.set(unsent.id, unsent);
      moved?.();
    });
    expect(shown).toEqual([draft, unsent]);
    expect(lookedUp).toEqual(new Set(["draft", "unsent"]));

    const unchanged = shown;
    await act(async () => moved?.());
    expect(shown).toBe(unchanged);

    await act(async () => mounted?.update(reading(["unsent"])));
    expect(shown).toEqual([unsent]);
  } finally {
    await act(async () => mounted?.unmount());
    vi.unstubAllGlobals();
  }
});

it("renders a reader of the kept Inbox once, unless the rows moved before it was listening", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let moves = 0;
  let renders = 0;

  const source: InboxRowsSource = {
    standing: () => undefined,
    whole: () => undefined,
    messages: () => undefined,
    moves: () => moves,
    threadsSaying: async () => new Map(),
    wordsMoved: () => () => undefined,
    row: () => undefined,
    watch: () => () => undefined,
  };

  function Reader({ movesAtMount }: { readonly movesAtMount: number }) {
    useLayoutEffect(() => {
      moves += movesAtMount;
    }, [movesAtMount]);
    useInboxRowsPlace();
    renders += 1;

    return null;
  }

  async function rendersOfOpen(movesAtMount: number) {
    renders = 0;
    let mounted: ReactTestRenderer | undefined;
    await act(async () => {
      mounted = create(
        createElement(InboxRowsContext, { value: source }, createElement(Reader, { movesAtMount })),
      );
    });
    const counted = renders;
    await act(async () => mounted?.unmount());

    return counted;
  }

  try {
    expect(await rendersOfOpen(0)).toBe(1);
    expect(await rendersOfOpen(1)).toBe(2);
  } finally {
    vi.unstubAllGlobals();
  }
});
