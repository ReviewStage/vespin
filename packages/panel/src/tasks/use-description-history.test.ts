// @vitest-environment jsdom

import assert from "node:assert/strict";
import { DESCRIPTION_ACTOR, type DescriptionRevisionLine } from "@repo/features/task-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type DescriptionHistorySource, useDescriptionHistory } from "./use-description-history.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const TASK_ID = "3a5c7e9b-1d2f-4a6b-8c0e-4f6a8b0c2d15";

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function revision(seq: number): DescriptionRevisionLine {
  return {
    seq,
    lastEdit: { actor: DESCRIPTION_ACTOR.DEVELOPER, at: seq * 10, duringCall: false },
    startedAt: seq * 10 - 5,
    changes: 1,
  };
}

function History({
  source,
  pageable,
}: {
  source: DescriptionHistorySource;
  pageable: boolean;
}): null {
  useDescriptionHistory({
    source,
    taskId: TASK_ID,
    history: {
      rows: { revisions: [revision(9), revision(8)], earlier: 8 },
      failed: false,
      pageable,
      onRetry: () => undefined,
    },
    editedAt: undefined,
    name: undefined,
    at: { revision: undefined, opened: undefined, listed: true },
    seek: 5,
    narrow: false,
    onMove: () => undefined,
    onSought: () => undefined,
    onRestored: () => undefined,
  });

  return null;
}

test("a history drawn from the device's kept row waits to read older versions until its held read can page them", () => {
  const asked: number[] = [];

  const source: DescriptionHistorySource = {
    readPage: (_taskId, before) => {
      asked.push(before);

      return Promise.resolve({ revisions: [] });
    },
    restore: () => Promise.resolve(false),
  };

  root = createRoot(document.createElement("div"));

  const drawn = (pageable: boolean) =>
    act(() => root?.render(withQueryClient(createElement(History, { source, pageable }))));

  drawn(false);
  assert.deepEqual(asked, [], "nothing is paged against the kept row");

  drawn(true);
  assert.deepEqual(asked, [8], "the held read pages from the same cursor once it answers");
});
