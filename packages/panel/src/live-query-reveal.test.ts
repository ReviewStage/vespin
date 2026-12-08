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

async function shownAgainAfterCleanup(id: string, whileHidden: (notes: NotesCollection) => void) {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  const notes = notesCollection(id);
  const drawn: NotesRead[] = [];

  function Notes() {
    const read = useNotes(notes);

    drawn.push(read);

    return null;
  }

  function placed(mode: ActivityMode): void {
    act(() => root?.render(createElement(Activity, { mode, children: createElement(Notes) })));
  }

  root = createRoot(document.createElement("div"));
  placed("visible");
  const held = drawn.at(-1);

  placed("hidden");
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  assert.equal(drawn.at(-1)?.collection.status, "cleaned-up");
  whileHidden(notes);
  placed("visible");

  return { drawn, held };
}

type NotesCollection = ReturnType<typeof notesCollection>;

type NotesRead = ReturnType<typeof useNotes>;

function notesCollection(id: string) {
  return createCollection(
    localOnlyCollectionOptions({ id, getKey: (note: Note) => note.id, initialData: [...NOTES] }),
  );
}

function useNotes(notes: NotesCollection) {
  return useLiveQuery((q) =>
    q.from({ note: notes }).select(({ note }) => ({ id: note.id, words: note.words })),
  );
}

function wordsOf(read: NotesRead | undefined): readonly string[] | undefined {
  return read?.data.map((note) => note.words);
}

test("a live read hidden long enough for its query to be cleaned up hands back the rows it held when shown again", async () => {
  const { drawn, held } = await shownAgainAfterCleanup("notes-kept", () => undefined);

  assert.deepEqual(wordsOf(held), ["Send the invites", "Count the seats"]);
  assert.deepEqual(
    drawn.map((read) => read === held),
    drawn.map(() => true),
  );
});

test("a live read whose rows changed while it was hidden and cleaned up shows the change when shown again", async () => {
  const { drawn } = await shownAgainAfterCleanup("notes-edited", (notes) => {
    notes.update("note-seats", (note) => {
      Object.assign(note, { words: "Count the seats twice" });
    });
  });

  assert.deepEqual(wordsOf(drawn.at(-1)), ["Send the invites", "Count the seats twice"]);
});
