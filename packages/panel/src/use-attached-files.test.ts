// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { UploadedAttachment } from "@repo/features/agent-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { mp4Bytes } from "@repo/wire/testing";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, it } from "vitest";
import { installShownFailureReporter } from "./failure-report.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";
import { type AttachedFiles, useAttachedFiles } from "./use-attached-files.js";

const TRACED = {
  getActiveSpan: () => undefined,
  getCurrentScope: () => ({
    getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
  }),
} as const;

afterEach(() => {
  document.body.innerHTML = "";
});

function unreadableFile(name: string, cause: unknown): File {
  return Object.assign(new File(["words"], name, { type: "text/plain" }), {
    arrayBuffer: () => Promise.reject(cause),
  });
}

async function attachUnreadable(cause: unknown) {
  fakeAppBridge({});
  const issues: Error[] = [];
  const refusals: (string | undefined)[] = [];
  let attached: AttachedFiles | undefined;

  const recording: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error);

      return "";
    },
    logger: { warn: () => undefined, error: () => undefined },
    ...TRACED,
  };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recording, report),
    testQueryClientNow(),
  );

  function Probe() {
    attached = useAttachedFiles({ onRefusal: (words) => refusals.push(words) });

    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(Probe)));

  await act(async () => {
    attached?.attach([unreadableFile("notes.txt", cause)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  act(() => root.unmount());
  uninstall();

  return { issues, refusals };
}

it("tells the reader a file that moved or can't be read is gone, and opens no issue", async () => {
  const gone = [
    new DOMException("A requested file or directory could not be found", "NotFoundError"),
    new DOMException("The requested file could not be read", "NotReadableError"),
  ];

  for (const cause of gone) {
    const { issues, refusals } = await attachUnreadable(cause);
    assert.deepEqual(issues, []);
    assert.deepEqual(refusals.at(-1), "notes.txt was moved or can't be read.");
  }
});

it("still opens an issue when a file's read fails for another reason", async () => {
  const { issues, refusals } = await attachUnreadable(new TypeError("boom"));
  assert.equal(issues.length, 1);
  assert.deepEqual(refusals.at(-1), "notes.txt couldn't be read.");
});

it("holds a video past the message's room as the upload it went to storage by, never read into the message", async () => {
  fakeAppBridge({});
  const video = new Uint8Array(10_000_000);
  video.set(mp4Bytes(4, 3));

  const file = Object.assign(new File([video], "recording.mov", { type: "video/quicktime" }), {
    arrayBuffer: () => Promise.reject(new TypeError("read whole")),
  });

  const uploaded: [string, string, number][] = [];
  const refusals: (string | undefined)[] = [];
  let attached: AttachedFiles<UploadedAttachment> | undefined;

  function Probe() {
    attached = useAttachedFiles<UploadedAttachment>({
      onRefusal: (words) => refusals.push(words),
      upload: (put, name, mediaType) => {
        uploaded.push([name, mediaType, put.size]);

        return Promise.resolve({ name, mediaType, upload: "fixture-upload", byteCount: put.size });
      },
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(Probe)));

  await act(async () => {
    attached?.attach([file]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const held = attached?.attachments;
  act(() => root.unmount());

  assert.deepEqual(uploaded, [["recording.mov", "video/mp4", 10_000_000]]);
  assert.deepEqual(held, [
    {
      name: "recording.mov",
      mediaType: "video/mp4",
      upload: "fixture-upload",
      byteCount: 10_000_000,
    },
  ]);
  assert.deepEqual(
    refusals.filter((words) => words !== undefined),
    [],
  );
});
