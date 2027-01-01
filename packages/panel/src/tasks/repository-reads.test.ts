// @vitest-environment jsdom

import { PULL_REQUEST_PART, type PullRequestPart } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import type { TaskTreeAnswer } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { RepositoryReadPlace } from "@repo/host/app-state";
import type { LiveReadEvent } from "@repo/host/contract";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { liveStreams } from "../testing/live-streams.js";
import { useChangesReads } from "./agent-changes-tab.js";
import { useMentionPathsRead } from "./mention-paths-read.js";
import type { PullRequestSource } from "./pull-request-source.js";

const WORKSPACE_ID = "workspace-1";

const REPOSITORY = "acme/relay";

const PULL_REQUEST = { workspaceId: WORKSPACE_ID, repository: REPOSITORY, number: 7 };

const document = signedInAs({ id: "dana", email: "dana@example.com", name: "Dana" });

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

async function draw(reader: () => null): Promise<void> {
  root ??= createRoot(window.document.createElement("div"));
  await act(async () => root?.render(withQueryClient(createElement(reader))));
}

async function stream(
  open: ReadonlySet<(event: LiveReadEvent) => Promise<void>>,
  event: LiveReadEvent,
): Promise<void> {
  await act(async () => {
    for (const tell of open) await tell(event);
  });
}

test("a mention's paths rest while the picker is closed, then draw what the host streams", async () => {
  const { open, follow } = liveStreams<typeof ACT_KIND.TASKS_PATHS_FOLLOW>();
  const opened = vi.fn<(place: RepositoryReadPlace) => void>();
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.TASKS_PATHS_FOLLOW]: (key) => {
      opened(key);

      return Promise.resolve(follow());
    },
  });
  writeAppState(document);

  let picking = false;
  let now: ReturnType<typeof useMentionPathsRead> | undefined;

  const place = {
    taskId: undefined,
    workspace: "acme",
    workspaceId: WORKSPACE_ID,
    repository: REPOSITORY,
    everyRepository: false,
  };

  function Reader(): null {
    now = useMentionPathsRead(place, picking);

    return null;
  }

  await draw(Reader);
  expect(opened).not.toHaveBeenCalled();

  picking = true;
  await draw(() => Reader());
  await vi.waitFor(() => expect(open.size).toBe(1));
  expect(opened).toHaveBeenCalledExactlyOnceWith({
    workspaceId: WORKSPACE_ID,
    repository: REPOSITORY,
  });
  expect(now?.reading).toBe(true);

  const rows: TaskTreeAnswer = {
    folder: {
      path: "",
      repository: REPOSITORY,
      branch: "main",
      entries: [{ name: "src/seats.ts", kind: "file" }],
      truncated: false,
    },
  };

  await stream(open, { slice: LIVE_READ.REPOSITORY_PATHS, read: { rows } });
  await vi.waitFor(() => expect(now?.rows).toHaveLength(1));
  expect(now?.reading).toBe(false);
});

test("changes the window already held are the same reading once their stream says them again, so the viewed files are not asked again", async () => {
  const { open, follow } = liveStreams<typeof ACT_KIND.PULL_REQUESTS_PART_FOLLOW>();
  const retried = vi.fn<(part: PullRequestPart) => void>();
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.PULL_REQUESTS_PART_FOLLOW]: () => Promise.resolve(follow()),
    [ACT_KIND.PULL_REQUESTS_PART_RETRY]: async ({ part }) => retried(part),
  });

  const changes = {
    pullRequest: {
      repository: REPOSITORY,
      url: `https://github.com/${REPOSITORY}/pull/7`,
      headSha: "c0ffee",
      files: [],
      truncated: false,
    },
  };

  const viewed = {
    outcome: PULL_REQUEST_WRITE_OUTCOME.DONE,
    files: [{ path: "src/seats.ts", state: FILE_VIEWED_STATE.VIEWED }],
  };

  writeAppState({
    ...document,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: {
      [WORKSPACE_ID]: { [REPOSITORY]: { "7": { rows: changes } } },
    },
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: {
      [WORKSPACE_ID]: { [REPOSITORY]: { "7": { rows: viewed } } },
    },
  });

  let now: ReturnType<typeof useChangesReads> | undefined;

  // SAFETY: the changes read asks for the source's own pull request, and writes nothing here.
  const source = { pullRequest: PULL_REQUEST } as PullRequestSource;

  await draw(function Reader() {
    now = useChangesReads(source, true);

    return null;
  });
  await vi.waitFor(() => expect(open.size).toBe(2));
  const count = now?.count;

  await stream(open, {
    slice: LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
    read: { rows: structuredClone(changes) },
  });

  expect(now?.count).toBe(count);
  expect(retried).not.toHaveBeenCalled();

  await stream(open, {
    slice: LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES,
    read: { rows: { pullRequest: { ...changes.pullRequest, headSha: "decaf" } } },
  });
  await vi.waitFor(() => expect(retried).toHaveBeenCalledExactlyOnceWith(PULL_REQUEST_PART.VIEWED));
});
