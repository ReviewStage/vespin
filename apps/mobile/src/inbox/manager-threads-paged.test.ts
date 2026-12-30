import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING } from "@repo/host/held-read";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { appState } from "../host/use-app-state.js";
import { type ManagerThreadsPaged, useManagerThreadsPagedOver } from "./manager-threads-paged.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

// SAFETY: paging counts the threads and reads none of their fields.
const THREAD = {} as ManagerThreadView;

async function mounted(more: readonly boolean[]) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const answers = [...more];
  const client = new QueryClient();

  // SAFETY: the store reads the run, and the hook only the account.
  appState.write({
    run: { fixtureMode: false },
    account: { status: ACCOUNT_STATUS.SIGNED_IN, id: "ada" },
  } as AppStateSnapshot);

  const device = vi.fn(async () => ({ more: answers.shift() ?? false }));

  const acts = { [ACT_KIND.POOL_ROWS_OLDER]: device };

  const draws: ManagerThreadsPaged[] = [];

  function Feed({ page }: { readonly page: ManagerThreadsPageView }) {
    draws.push(
      useManagerThreadsPagedOver(acts, { page, standing: HELD_STANDING.LIVE, retry: () => {} }),
    );

    return null;
  }

  const drawn = (page: ManagerThreadsPageView) =>
    createElement(QueryClientProvider, { client }, createElement(Feed, { page }));

  const feed = await act(async () => create(drawn({ threads: [] })));

  return {
    device,
    now: () => draws.at(-1),
    show: (page: ManagerThreadsPageView) => act(async () => feed.update(drawn(page))),
    reachEnd: () => act(async () => draws.at(-1)?.onAtEnd?.(true)),
  };
}

it("threads kept on the device are paged until an older read finds none, and a later change does not ask again", async () => {
  const feed = await mounted([true, false]);

  await feed.reachEnd();
  await feed.show({ threads: [] });
  await feed.reachEnd();
  expect(feed.device).toHaveBeenCalledTimes(2);

  await feed.show({ threads: [] });
  expect(feed.now()?.onAtEnd).toBeUndefined();
});

it("a list the device rebuilds shorter after its end offers older threads again", async () => {
  const feed = await mounted([false]);
  const whole = { threads: [THREAD, THREAD] };

  await feed.show(whole);
  await feed.reachEnd();
  expect(feed.now()?.onAtEnd).toBeUndefined();

  await feed.show({ threads: [THREAD] });
  expect(feed.now()?.onAtEnd).toBeDefined();
});
