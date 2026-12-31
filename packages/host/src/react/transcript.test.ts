import { type AgentTranscriptKey, TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import { type AppStateSnapshot, type AppTranscript, OWN_TRANSCRIPT } from "../app-state.js";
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
  transcriptQuery,
  useLiveRead,
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

const transcriptAt = (cursor: string): AppTranscript => ({ messages: [], pages: 1, cursor });

const ADA = transcriptAt("ada-own");

const ADA_CALL = transcriptAt("ada-call");

const GRACE = transcriptAt("grace-own");

const ADA_KEY: AgentTranscriptKey = { kind: TRANSCRIPT_KIND.AGENT, agentId: "ada" };

const ADA_CALL_KEY: AgentTranscriptKey = { ...ADA_KEY, callId: "call-1" };

const GRACE_KEY: AgentTranscriptKey = { kind: TRANSCRIPT_KIND.AGENT, agentId: "grace" };

it("follows an agent's own transcript or one of its calls', tries a failed read again, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_TRANSCRIPT]: followed,
    [ACT_KIND.AGENTS_TRANSCRIPT_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<AppTranscript> | undefined;

  function Transcript({ transcript }: { readonly transcript: AgentTranscriptKey | undefined }) {
    read = useLiveRead(transcriptQuery(transcript));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a transcript alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (transcript: AgentTranscriptKey | undefined) =>
    createElement(HostDataProvider, props, createElement(Transcript, { transcript }));

  const write = (transcripts: AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.TRANSCRIPT]: transcripts })));

  const page = await act(async () => create(drawn(undefined)));

  await write({
    ada: { "call-1": { rows: ADA_CALL } },
    grace: { [OWN_TRANSCRIPT]: { rows: GRACE } },
  });
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn(ADA_KEY)));
  expect(followed.mock.calls).toEqual([[ADA_KEY]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn({ ...ADA_KEY })));
  expect(followed).toHaveBeenCalledOnce();
  expect(stopped).not.toHaveBeenCalled();

  await write({
    ada: { [OWN_TRANSCRIPT]: { failed: true }, "call-1": { rows: ADA_CALL } },
    grace: { [OWN_TRANSCRIPT]: { rows: GRACE } },
  });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[ADA_KEY]]);

  await write({
    ada: { [OWN_TRANSCRIPT]: { rows: ADA }, "call-1": { rows: ADA_CALL } },
    grace: { [OWN_TRANSCRIPT]: { rows: GRACE } },
  });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA });

  await act(async () => page.update(drawn(ADA_CALL_KEY)));
  expect(followed).toHaveBeenLastCalledWith(ADA_CALL_KEY);
  expect(stopped).toHaveBeenCalledOnce();
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA_CALL });

  await act(async () => page.update(drawn(GRACE_KEY)));
  expect(followed).toHaveBeenLastCalledWith(GRACE_KEY);
  expect(stopped).toHaveBeenCalledTimes(2);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: GRACE });

  await act(async () => page.update(drawn(undefined)));
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledTimes(3);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(3);
});
