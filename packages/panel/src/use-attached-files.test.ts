// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { AgentAttachment, UploadedAttachment } from "@repo/features/agent-wire";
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

function videoFile(name: string, bytes: number): File {
  const video = new Uint8Array(bytes);
  video.set(mp4Bytes(4, 3));

  return new File([video], name, { type: "video/quicktime" });
}

function uploading(options: { readonly most?: number; readonly held?: boolean } = {}) {
  fakeAppBridge({});
  const uploaded: [string, string, number][] = [];
  const refusals: (string | undefined)[] = [];
  const landing: (() => void)[] = [];
  const written: (readonly unknown[])[] = [];
  let attached: AttachedFiles<UploadedAttachment> | undefined;

  function Probe() {
    attached = useAttachedFiles<UploadedAttachment>({
      onRefusal: (words) => refusals.push(words),
      most: options.most,
      holder: {
        attachments: [],
        update: (next) => {
          written.push(next([]));
        },
      },
      upload: (put, name, mediaType) => {
        uploaded.push([name, mediaType, put.size]);
        const answer = { name, mediaType, upload: "fixture-upload", byteCount: put.size };

        return options.held === true
          ? new Promise((resolve) => landing.push(() => resolve(answer)))
          : Promise.resolve(answer);
      },
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(Probe)));

  const attach = async (files: readonly File[]) => {
    await act(async () => {
      attached?.attach(files);

      for (let turn = 0; turn < 4; turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
  };

  return {
    uploaded,
    refusals,
    attach,
    land: async () => {
      await act(async () => {
        for (const resolve of landing.splice(0)) resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
    written,
    unmount: () => act(() => root.unmount()),
  };
}

it("holds a video past the message's room as the upload it went to storage by, and sends one that fits inline as before", async () => {
  const box = uploading();
  await box.attach([videoFile("clip.mov", 1_000_000), videoFile("recording.mov", 10_000_000)]);
  box.unmount();
  const held = box.written.at(-1) as readonly (AgentAttachment | UploadedAttachment)[] | undefined;

  assert.deepEqual(box.uploaded, [["recording.mov", "video/mp4", 10_000_000]]);
  assert.deepEqual(
    held?.map((file) => [file.name, "upload" in file ? file.upload : "inline"]),
    [
      ["clip.mov", "inline"],
      ["recording.mov", "fixture-upload"],
    ],
  );
  assert.deepEqual(
    box.refusals.filter((words) => words !== undefined),
    [],
  );
});

it("refuses a video past a full message before it uploads, and keeps no upload that lands after the box is gone", async () => {
  const full = uploading({ most: 1 });
  await full.attach([videoFile("first.mov", 10_000_000), videoFile("second.mov", 10_000_000)]);
  full.unmount();

  assert.deepEqual(full.uploaded, [["first.mov", "video/mp4", 10_000_000]]);
  assert.equal(full.refusals.at(-1), "A message can carry up to 1 files.");

  const discarded = uploading({ held: true });
  await discarded.attach([videoFile("late.mov", 10_000_000)]);
  discarded.unmount();
  await discarded.land();

  assert.deepEqual(discarded.uploaded, [["late.mov", "video/mp4", 10_000_000]]);
  assert.deepEqual(discarded.written, []);
});
