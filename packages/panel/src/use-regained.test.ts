// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { signedInAs } from "./testing/app-state.js";
import { settleQueries, withQueryClient, writeAppState } from "./testing/copy-feedback.js";
import { useRegained } from "./use-regained.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const SIGNED_IN = signedInAs(ACCOUNT);

const reachable = (stands: boolean) => ({
  ...SIGNED_IN,
  network: { ...SIGNED_IN.network, online: true, reachable: stands },
});

let root: Root | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
});

test("a connection that comes back as the reader is drawn is heard, once", async () => {
  writeAppState(reachable(false));
  const regained = vi.fn<() => void>();

  function Reader(): null {
    useRegained(regained);

    return null;
  }

  function Returning(): React.JSX.Element {
    useLayoutEffect(() => writeAppState(reachable(true)), []);

    return createElement(Reader);
  }

  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(Returning))));
  await settleQueries();

  assert.equal(regained.mock.calls.length, 1);
});
