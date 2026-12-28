import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING } from "@repo/host/held-read";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { appStateQuery } from "../host/app-state-query.js";
import { type ManagerThreadsPaged, useManagerThreadsPagedOver } from "./manager-threads-paged.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

// SAFETY: paging counts the threads and reads none of their fields.
const THREAD = {} as ManagerThreadView;

async function mounted(syncApplied: AppStateSnapshot["syncApplied"], more: readonly boolean[]) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const answers = [...more];
  const client = new QueryClient();

  // SAFETY: the hook reads only the account and what sync has applied.
  client.setQueryData(appStateQuery.queryKey, {
    account: { status: ACCOUNT_STATUS.SIGNED_IN, id: "ada" },
    syncApplied,
  } as AppStateSnapshot);

  const device = vi.fn(async () => ({ more: answers.shift() ?? false }));
  const service = vi.fn(async (_asked: { readonly before: number }) => ({ landed: true }));

  const acts = {
    [ACT_KIND.POOL_ROWS_OLDER]: device,
    [ACT_KIND.AGENTS_MANAGER_THREADS_OLDER]: service,
  };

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
    service,
    now: () => draws.at(-1),
    show: (page: ManagerThreadsPageView) => act(async () => feed.update(drawn(page))),
    reachEnd: () => act(async () => draws.at(-1)?.onAtEnd?.(true)),
  };
}

it("threads kept on the device are paged until an older read finds none, and a later change does not ask again", async () => {
  const feed = await mounted([SYNC_FAMILY.MESSAGES.switch], [true, false]);

  await feed.reachEnd();
  await feed.show({ threads: [] });
  await feed.reachEnd();
  expect(feed.device).toHaveBeenCalledTimes(2);

  await feed.show({ threads: [] });
  expect(feed.now()?.onAtEnd).toBeUndefined();
  expect(feed.service).not.toHaveBeenCalled();
});

it("a list the device rebuilds shorter after its end offers older threads again", async () => {
  const feed = await mounted([SYNC_FAMILY.MESSAGES.switch], [false]);
  const whole = { threads: [THREAD, THREAD] };

  await feed.show(whole);
  await feed.reachEnd();
  expect(feed.now()?.onAtEnd).toBeUndefined();

  await feed.show({ threads: [THREAD] });
  expect(feed.now()?.onAtEnd).toBeDefined();
});

it("threads the service serves are paged by the page's own cursor", async () => {
  const feed = await mounted([], []);

  expect(feed.now()?.onAtEnd).toBeUndefined();
  await feed.show({ threads: [], before: 7 });
  await feed.reachEnd();

  expect(feed.service.mock.calls).toEqual([[{ before: 7 }]]);
  expect(feed.device).not.toHaveBeenCalled();
});
