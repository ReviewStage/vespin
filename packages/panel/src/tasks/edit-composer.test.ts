// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { AgentTranscriptMessage, MessageAttachment } from "@repo/features/agent-wire";
import { KEPT_IMAGE_PROVIDER_KEY } from "@repo/features/conversation-picture-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MESSAGE_ROLE } from "@repo/wire";
import { mp4Bytes } from "@repo/wire/testing";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls, fakeAppBridge } from "../testing/app-bridge.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
} from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { AgentPicturesProvider } from "./agent-pictures.js";
import { EditComposer } from "./edit-composer.js";

const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

const roots: Root[] = [];

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await new Promise((done) => setTimeout(done, 0));
  });
  await settleQueries();
}

test("Edit on a sent message whose video was kept by upload sends it as an upload again, and names it where it cannot be uploaded", async () => {
  const video = new Uint8Array(8_000_000);
  video.set(mp4Bytes(4, 3));
  // V8 keeps a slice of a two-byte string two-byte, the form in which a regex over the whole URL overflowed its stack.
  const twoByteBase64 = `\u4e00${Buffer.from(video).toString("base64")}`.slice(1);
  let uploads = 0;

  fakeAppBridge({});
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: () => {
      uploads += 1;

      return Promise.resolve(
        uploads === 1
          ? { upload: "signed-again", url: "https://blob.test/put", headers: {} }
          : { failure: AGENT_CALL_FAILURE.UNANSWERED },
      );
    },
  });
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

  const message: AgentTranscriptMessage = {
    id: "sent-video",
    role: MESSAGE_ROLE.USER,
    parts: [
      { type: "text", text: "Watch this" },
      {
        type: "file",
        mediaType: "video/mp4",
        filename: "Screen Recording.mov",
        url: "",
        providerMetadata: { [KEPT_IMAGE_PROVIDER_KEY]: { attachmentId: "kept-video" } },
      },
    ],
  };

  const sent: (readonly MessageAttachment[])[] = [];
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(
          AgentPicturesProvider,
          {
            value: {
              owner: AGENT,
              shownBy: AGENT,
              read: () => Promise.resolve({ contentType: "video/mp4", base64: twoByteBase64 }),
            },
          },
          createElement(EditComposer, {
            message,
            words: "Watch this",
            edit: {
              agentId: AGENT,
              skills: undefined,
              cuts: false,
              onCancel: () => undefined,
              onSend: (_words, attachments) => sent.push(attachments),
            },
          }),
        ),
      ),
    ),
  );
  await settle();

  assert.ok(
    composerEditor(container).textContent?.includes("Screen Recording.mov"),
    "a file its words never named stands in them, never sent unseen",
  );

  pressInComposer(container, "Enter");
  await settle();

  assert.deepEqual(sent, [
    [
      {
        name: "Screen Recording.mov",
        mediaType: "video/mp4",
        upload: "signed-again",
        byteCount: video.byteLength,
      },
    ],
  ]);

  pressInComposer(container, "Enter");
  await settle();

  assert.equal(sent.length, 1, "a video that cannot be uploaded is not sent");
  assert.ok(
    container.textContent?.includes("Screen Recording.mov couldn't be uploaded."),
    container.textContent ?? "",
  );
});
