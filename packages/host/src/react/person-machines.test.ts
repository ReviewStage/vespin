import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { LiveReadSlices, StagedAppState } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING } from "../held-read.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostFollow,
  type LiveReadHeld,
  personMachinesQuery,
  useLiveRead,
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<StagedAppState> = {}): StagedAppState => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

const machinesOf = (userId: string, id: string): readonly WorkspaceMachine[] => [
  { id, userId, name: `Mac ${id}`, platform: DEVICE_PLATFORM.DARWIN, online: true },
];

const ADA = machinesOf("ada", "acme-ada");

const GRACE = machinesOf("grace", "acme-grace");

const ADA_ELSEWHERE = machinesOf("ada", "other-ada");

it("follows one member's machines in one workspace, tries a failed read again, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_PERSON_MACHINES_FOLLOW]: followed,
    [ACT_KIND.WORKSPACE_PERSON_MACHINES_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<readonly WorkspaceMachine[]> | undefined;

  interface Reads {
    readonly workspaceId?: string;
    readonly userId?: string;
  }

  function PersonMachines({ workspaceId, userId }: Reads) {
    read = useLiveRead(personMachinesQuery(workspaceId, userId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a member's machines alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(PersonMachines, reads));

  const write = (machines: LiveReadSlices[typeof LIVE_READ.PERSON_MACHINES]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.PERSON_MACHINES]: machines })));

  const page = await act(async () => create(drawn({})));

  await write({ acme: { grace: { rows: GRACE } }, other: { ada: { rows: ADA_ELSEWHERE } } });

  for (const missing of [{}, { workspaceId: "acme" }, { userId: "ada" }]) {
    await act(async () => page.update(drawn(missing)));
    expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  }

  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ workspaceId: "acme", userId: "ada" })));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme", userId: "ada" }]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({
    acme: { ada: { failed: true }, grace: { rows: GRACE } },
    other: { ada: { rows: ADA_ELSEWHERE } },
  });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme", userId: "ada" }]]);

  await write({
    acme: { ada: { rows: ADA }, grace: { rows: GRACE } },
    other: { ada: { rows: ADA_ELSEWHERE } },
  });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA });
  expect(stopped).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ workspaceId: "acme", userId: "grace" })));
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "acme", userId: "grace" });
  expect(stopped).toHaveBeenCalledOnce();
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: GRACE });

  await act(async () => page.update(drawn({ workspaceId: "other", userId: "ada" })));
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other", userId: "ada" });
  expect(stopped).toHaveBeenCalledTimes(2);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA_ELSEWHERE });

  await act(async () => page.unmount());
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledTimes(3);
});
