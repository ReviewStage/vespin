import { useHeldValue } from "@repo/ui-native/held-value";
import { act, createElement, Fragment } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { followedRead } from "./followed-read.js";
import type { AppStates } from "./host/app-active.js";
import { LAUNCH_PHASE, noteLaunchPhase } from "./launch-phases.js";

it("reads once for every hook after the first frame, again on return, and stops with the last", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const listeners = new Set<Parameters<AppStates["addEventListener"]>[1]>();
  let reads = 0;

  const followed = followedRead(
    async () => {
      reads += 1;

      return reads;
    },
    () => undefined,
    {
      addEventListener: (_event, listener) => {
        listeners.add(listener);

        return { remove: () => listeners.delete(listener) };
      },
    },
  );

  const shown: (number | undefined)[] = [];

  function Reader({ at }: { readonly at: number }) {
    shown[at] = useHeldValue(followed);

    return null;
  }

  const readers = (count: number) =>
    createElement(
      Fragment,
      null,
      Array.from({ length: count }, (_, at) => createElement(Reader, { key: at, at })),
    );

  const root = await act(async () => create(readers(3)));
  expect(reads).toBe(0);

  await act(async () => noteLaunchPhase(LAUNCH_PHASE.FIRST_FRAME));
  expect(shown).toEqual([1, 1, 1]);
  expect(listeners.size).toBe(1);

  await act(async () => root.update(readers(4)));
  expect(shown).toEqual([1, 1, 1, 1]);

  await act(async () => {
    for (const listener of listeners) listener("active");
  });
  expect(shown).toEqual([2, 2, 2, 2]);

  await act(async () => root.update(readers(1)));
  expect(listeners.size).toBe(1);

  await act(async () => root.unmount());
  expect(listeners.size).toBe(0);
});
