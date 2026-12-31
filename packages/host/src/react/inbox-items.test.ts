import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import { appStateStore } from "../app-state-slices.js";
import type { ActPortClient } from "../contract/index.js";
import { taskListFollowing } from "../task-list-following.js";
import { HostDataProvider, type HostFollow, useInboxItemsRetry } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads the inbox again only when asked, through one stable call that tells a refusal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const retried = vi.fn(() => Promise.resolve());
  const acts: Partial<ActPortClient> = { [ACT_KIND.AGENTS_INBOX_ITEMS_RETRY]: retried };
  const follows: HostFollow = () => () => undefined;
  const draws: (() => Promise<void>)[] = [];

  function Reader() {
    draws.push(useInboxItemsRetry());

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader asks for the inbox again alone.
    acts: acts as ActPortClient,
    follows,
    appState: appStateStore((tell) => tell()),
    taskList: taskListFollowing().collections,
  };

  const drawn = () => createElement(HostDataProvider, props, createElement(Reader));
  const page = await act(async () => create(drawn()));
  await act(async () => page.update(drawn()));

  expect(draws.length).toBeGreaterThan(1);
  expect(new Set(draws).size).toBe(1);
  expect(retried).not.toHaveBeenCalled();

  await draws.at(-1)?.();
  expect(retried).toHaveBeenCalledOnce();

  const refusal = new Error("refused");
  retried.mockRejectedValueOnce(refusal);
  await expect(draws.at(-1)?.()).rejects.toBe(refusal);

  await act(async () => page.unmount());
});
