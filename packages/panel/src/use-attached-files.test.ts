// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachment,
  type UploadedAttachment,
} from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { mp4Bytes, pngBytes } from "@repo/wire/testing";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { installShownFailureReporter } from "./failure-report.js";
import { attachmentChips } from "./tasks/attached-file-chips.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { testQueryClientNow } from "./testing/copy-feedback.js";
import { type AttachedFiles, fittedAttachments, useAttachedFiles } from "./use-attached-files.js";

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
  let heldFiles: readonly (AgentAttachment | UploadedAttachment)[] = [];
  const written: (readonly (AgentAttachment | UploadedAttachment)[])[] = [];
  let attached: AttachedFiles<UploadedAttachment> | undefined;
  let count = 0;

  function Probe() {
    attached = useAttachedFiles<UploadedAttachment>({
      onRefusal: (words) => refusals.push(words),
      most: options.most,
      holder: {
        get attachments() {
          return heldFiles;
        },
        update: (next) => {
          heldFiles = next(heldFiles);
          written.push(heldFiles);
        },
      },
      upload: (put, name, mediaType) => {
        uploaded.push([name, mediaType, put.size]);
        count += 1;

        const answer = {
          name,
          mediaType,
          upload:
            options.most === undefined && count === 1
              ? "fixture-upload"
              : `fixture-upload-${count}`,
          byteCount: put.size,
        };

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
  const held = box.written.at(-1);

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

it("uploads large recordings one at a time, so a drop never holds them all in memory", async () => {
  const box = uploading({ held: true });
  await box.attach([videoFile("first.mov", 10_000_000), videoFile("second.mov", 10_000_000)]);

  expect(box.uploaded.map(([name]) => name)).toStrictEqual(["first.mov"]);

  await box.land();
  await vi.waitFor(() =>
    expect(box.uploaded.map(([name]) => name)).toStrictEqual(["first.mov", "second.mov"]),
  );
  await box.land();
  box.unmount();

  expect(box.written.at(-1)?.map((file) => file.name)).toStrictEqual(["first.mov", "second.mov"]);
});

function pngFile(name: string, bytes: number): File {
  const image = new Uint8Array(bytes);
  image.set(pngBytes(2, 2));

  return new File([image], name, { type: AGENT_ATTACHMENT_TYPE.PNG });
}

it("uploads screenshots past the inline budget so four screenshots attach with previews and zero refusal", async () => {
  const box = uploading();
  const shots = [1, 2, 3, 4].map((index) => pngFile(`shot-${index}.png`, 1_300_000));
  await box.attach(shots);
  box.unmount();
  const held = box.written.at(-1) ?? [];

  expect(box.uploaded).toStrictEqual([
    ["shot-3.png", AGENT_ATTACHMENT_TYPE.PNG, 1_300_000],
    ["shot-4.png", AGENT_ATTACHMENT_TYPE.PNG, 1_300_000],
  ]);
  expect(held.map((file) => [file.name, "upload" in file ? "upload" : "inline"])).toStrictEqual([
    ["shot-1.png", "inline"],
    ["shot-2.png", "inline"],
    ["shot-3.png", "upload"],
    ["shot-4.png", "upload"],
  ]);
  expect(box.refusals.filter((words) => words !== undefined)).toStrictEqual([]);

  const chips = attachmentChips(held);

  expect(chips.every((chip) => chip.url.startsWith("data:image/png;base64,"))).toBe(true);
});

it("reads dropped files at once, uploads the overflow at once, keeps their order, and answers the first refusal in it", async () => {
  fakeAppBridge({});
  const names = ["shot-1.png", "shot-2.png", "shot-3.png", "notes.txt", "shot-4.png", "shot-5.png"];

  const attachRefusing = async (refused: readonly string[]) => {
    const lastRead = Promise.withResolvers<void>();
    const lastUpload = Promise.withResolvers<void>();
    const landed: string[] = [];
    const refusals: (string | undefined)[] = [];
    let attached: AttachedFiles<UploadedAttachment> | undefined;

    const files = names.map((name) => {
      if (name === "notes.txt") return new File(["words"], name, { type: "text/plain" });
      const shot = pngFile(name, 1_300_000);
      const read = shot.arrayBuffer.bind(shot);

      return Object.assign(shot, {
        arrayBuffer: async () => {
          if (name === "shot-5.png") lastRead.resolve();
          else await lastRead.promise;

          return read();
        },
      });
    });

    function Probe() {
      attached = useAttachedFiles<UploadedAttachment>({
        onRefusal: (words) => refusals.push(words),
        upload: async (file, name, mediaType) => {
          if (name === "shot-5.png") lastUpload.resolve();
          else await lastUpload.promise;
          landed.push(name);

          return refused.includes(name)
            ? undefined
            : { name, mediaType, upload: `dropped-${name}`, byteCount: file.size };
        },
      });

      return null;
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(createElement(Probe)));
    await act(async () => attached?.attach(files));
    await vi.waitFor(() => expect(attached?.reading).toBe(false));
    const held = attached?.now() ?? [];
    act(() => root.unmount());

    return {
      landed,
      refusal: refusals.at(-1),
      held: held.map((file) => [file.name, "upload" in file ? "upload" : "inline"]),
    };
  };

  const all = await attachRefusing([]);

  expect(all.landed[0]).toBe("shot-5.png");
  expect(all.landed.toSorted()).toStrictEqual(["shot-3.png", "shot-4.png", "shot-5.png"]);
  expect(all.refusal).toBeUndefined();
  expect(all.held).toStrictEqual([
    ["shot-1.png", "inline"],
    ["shot-2.png", "inline"],
    ["shot-3.png", "upload"],
    ["notes.txt", "inline"],
    ["shot-4.png", "upload"],
    ["shot-5.png", "upload"],
  ]);

  const some = await attachRefusing(["shot-5.png", "shot-4.png"]);

  expect(some.refusal).toBe(ATTACHMENT_REFUSAL.NOT_UPLOADED("shot-4.png"));
  expect(some.held).toStrictEqual([
    ["shot-1.png", "inline"],
    ["shot-2.png", "inline"],
    ["shot-3.png", "upload"],
    ["notes.txt", "inline"],
  ]);
});

it("serializes rapid screenshot pastes against an async React-state holder without racing inline room", async () => {
  fakeAppBridge({});
  const uploaded: [string, string, number][] = [];
  const refusals: (string | undefined)[] = [];
  let latestHeld: readonly (AgentAttachment | UploadedAttachment)[] = [];
  let attached: AttachedFiles<UploadedAttachment> | undefined;
  let count = 0;

  function AsyncHolderProbe() {
    const [files, setFiles] = useState<readonly (AgentAttachment | UploadedAttachment)[]>([]);
    latestHeld = files;

    attached = useAttachedFiles<UploadedAttachment>({
      onRefusal: (words) => refusals.push(words),
      holder: {
        attachments: files,
        update: (next) => setFiles(next),
      },
      upload: (put, name, mediaType) => {
        uploaded.push([name, mediaType, put.size]);
        count += 1;

        return Promise.resolve({
          name,
          mediaType,
          upload: `async-upload-${count}`,
          byteCount: put.size,
        });
      },
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(AsyncHolderProbe)));

  await act(async () => {
    attached?.attach([pngFile("a.png", 1_300_000)]);
    attached?.attach([pngFile("b.png", 1_300_000)]);
    attached?.attach([pngFile("c.png", 1_300_000)]);
    await new Promise((resolve) => setTimeout(resolve, 40));
  });

  act(() => root.unmount());
  container.remove();

  expect(uploaded).toStrictEqual([["c.png", AGENT_ATTACHMENT_TYPE.PNG, 1_300_000]]);
  expect(
    latestHeld.map((file) => [file.name, "upload" in file ? "upload" : "inline"]),
  ).toStrictEqual([
    ["a.png", "inline"],
    ["b.png", "inline"],
    ["c.png", "upload"],
  ]);
  expect(refusals.filter((words) => words !== undefined)).toStrictEqual([]);
});

it("fittedAttachments overflows inline images past 3 MB to presigned uploads with previews", async () => {
  const image = new Uint8Array(1_300_000);
  image.set(pngBytes(2, 2));
  const data = Buffer.from(image).toString("base64");
  const uploaded: [string, string, number][] = [];

  const files: readonly AgentAttachment[] = [1, 2, 3].map((index) => ({
    name: `edit-${index}.png`,
    mediaType: AGENT_ATTACHMENT_TYPE.PNG,
    data,
  }));

  const fitted = await fittedAttachments(files, async (file, name, mediaType) => {
    uploaded.push([name, mediaType, file.size]);

    return { name, mediaType, upload: `fitted-${uploaded.length}`, byteCount: file.size };
  });

  expect(fitted.refusal).toBeUndefined();
  expect(uploaded).toStrictEqual([["edit-3.png", AGENT_ATTACHMENT_TYPE.PNG, 1_300_000]]);
  expect(
    fitted.attachments.map((file) => [file.name, "upload" in file ? "upload" : "inline"]),
  ).toStrictEqual([
    ["edit-1.png", "inline"],
    ["edit-2.png", "inline"],
    ["edit-3.png", "upload"],
  ]);
  expect(attachmentChips(fitted.attachments)[2]?.url.startsWith("data:image/png;base64,")).toBe(
    true,
  );
});

it("fittedAttachments uploads at once, keeps the files' order, and answers the first refusal in it", async () => {
  const image = new Uint8Array(1_300_000);
  image.set(pngBytes(2, 2));
  const data = Buffer.from(image).toString("base64");

  const files: readonly AgentAttachment[] = [1, 2, 3, 4, 5].map((index) => ({
    name: `edit-${index}.png`,
    mediaType: AGENT_ATTACHMENT_TYPE.PNG,
    data,
  }));

  const fittedRefusing = async (refused: readonly string[]) => {
    const landed: string[] = [];
    const lastStarted = Promise.withResolvers<void>();

    const fitted = await fittedAttachments(files, async (file, name, mediaType) => {
      if (name === "edit-5.png") lastStarted.resolve();
      else await lastStarted.promise;
      landed.push(name);

      return refused.includes(name)
        ? undefined
        : { name, mediaType, upload: `fitted-${name}`, byteCount: file.size };
    });

    return { landed, fitted };
  };

  const all = await fittedRefusing([]);

  expect(all.landed[0]).toBe("edit-5.png");
  expect(all.fitted.refusal).toBeUndefined();
  expect(all.fitted.attachments.map((file) => file.name)).toStrictEqual(
    files.map((file) => file.name),
  );

  const some = await fittedRefusing(["edit-5.png", "edit-4.png"]);

  expect(some.landed[0]).toBe("edit-5.png");
  expect(some.fitted.refusal).toBe(ATTACHMENT_REFUSAL.NOT_UPLOADED("edit-4.png"));
  expect(some.fitted.attachments.map((file) => file.name)).toStrictEqual([
    "edit-1.png",
    "edit-2.png",
    "edit-3.png",
  ]);
});
