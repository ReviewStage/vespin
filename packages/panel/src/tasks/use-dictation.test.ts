// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACT_KIND } from "@repo/host/acts";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import type { ComposerEditorHandle } from "../description-editor/contract.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { type DictationControl, useDictation } from "./use-dictation.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NO_KEYWORDS: readonly string[] = [];

const microphone = { live: false };

class FakeAudioContext {
  state = "running";

  resume(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  createAnalyser() {
    return { fftSize: 0 };
  }

  createMediaStreamSource() {
    return { connect: () => undefined };
  }
}

class FakeMediaRecorder {
  state = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  start(): void {
    this.state = "recording";
    this.ondataavailable?.({ data: new Blob(["words"]) });
  }

  stop(): void {
    this.state = "inactive";
    this.onstop?.();
  }
}

const EDITOR = new Proxy(
  {},
  {
    get: (_, key) =>
      key === "mark"
        ? () => ({ insert: () => true, insertFiles: () => true, release: () => undefined })
        : () => undefined,
  },
);

let root: Root | undefined;

let dictation: DictationControl | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  dictation = undefined;
  microphone.live = false;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Composer(): null {
  dictation = useDictation({
    // SAFETY: the hook reads only `mark` and `focus` off the composer's editor, which the proxy answers.
    editor: { current: EDITOR as ComposerEditorHandle },
    keywords: NO_KEYWORDS,
    onNote: () => undefined,
  });

  return null;
}

test("leaving a kept page while dictating stops the microphone and sends nothing to transcribe", async () => {
  const transcribed: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.DICTATION_TRANSCRIBE) transcribed.push(request.payload);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({});
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("navigator", {
    ...navigator,
    mediaDevices: {
      enumerateDevices: () => Promise.resolve([]),
      getUserMedia: () => {
        microphone.live = true;

        return Promise.resolve({
          getTracks: () => [
            {
              stop: () => {
                microphone.live = false;
              },
            },
          ],
        });
      },
    },
  });

  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() =>
      root?.render(
        withQueryClient(createElement(KeptPane, { shown, children: createElement(Composer) })),
      ),
    );

  draw(true);
  await settleQueries();
  act(() => dictation?.start());
  await settleQueries();
  assert.equal(microphone.live, true);

  draw(false);
  await settleQueries();

  assert.equal(microphone.live, false);
  assert.deepEqual(transcribed, []);
});
