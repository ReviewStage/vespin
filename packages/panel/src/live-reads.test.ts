// @vitest-environment jsdom

import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { usePoolRows } from "@repo/host/react";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { poolRowsQuery, useHeld } from "./live-reads.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "./testing/copy-feedback.js";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

test("a read drawn through the panel's query and the host's own opens one follow", async () => {
  const followed: unknown[] = [];
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: (key) => {
      followed.push(key);

      return new Promise<never>(() => undefined);
    },
  });
  writeAppState(document);

  function Reader(): null {
    useHeld(poolRowsQuery(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana"));
    usePoolRows(POOL_KIND.INBOX_THREAD, POOL_INDEX.WHOLE, "user-dana");

    return null;
  }

  root = createRoot(window.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Reader))));

  expect(followed).toEqual([
    { kind: POOL_KIND.INBOX_THREAD, index: POOL_INDEX.WHOLE, value: "user-dana" },
  ]);
});
