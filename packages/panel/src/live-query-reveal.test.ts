// @vitest-environment jsdom

import assert from "node:assert/strict";
import { createCollection, localOnlyCollectionOptions, useLiveQuery } from "@tanstack/react-db";
import { Activity, type ActivityProps, act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";

interface Note {
  readonly id: string;
  readonly words: string;
}

const NOTES: readonly Note[] = [
  { id: "note-seats", words: "Count the seats" },
  { id: "note-invites", words: "Send the invites" },
];

type ActivityMode = NonNullable<ActivityProps["mode"]>;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.useRealTimers();
});

test("a live read hidden long enough for its query to be cleaned up hands back the rows it held when shown again", async () => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  const notes = createCollection(
    localOnlyCollectionOptions({
      id: "notes",
      getKey: (note: Note) => note.id,
      initialData: [...NOTES],
    }),
  );

  const drawn: unknown[] = [];

  function Notes() {
    const { data } = useLiveQuery((q) =>
      q.from({ note: notes }).select(({ note }) => ({ id: note.id, words: note.words })),
    );

    drawn.push(data);

    return null;
  }

  function placed(mode: ActivityMode): void {
    act(() => root?.render(createElement(Activity, { mode, children: createElement(Notes) })));
  }

  root = createRoot(document.createElement("div"));
  placed("visible");
  const held = drawn.at(-1);
  assert.ok(Array.isArray(held));
  assert.equal(held.length, NOTES.length);

  placed("hidden");
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  placed("visible");

  assert.deepEqual(
    drawn.map((data) => data === held),
    drawn.map(() => true),
  );
});
