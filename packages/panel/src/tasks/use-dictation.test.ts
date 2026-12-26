// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACT_KIND } from "@repo/host/acts";
import { COMMAND_KEY, installCommandKey } from "@repo/settings/shortcuts";
import { KeptPane } from "@repo/ui";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import type { ComposerEditorHandle } from "../description-editor/contract.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
} from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { MessageBox, useMessageBox } from "./message-box.js";
import { type DictationControl, useDictating, useDictation } from "./use-dictation.js";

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
    return { fftSize: 0, getByteTimeDomainData: () => undefined };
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

let callHeld = false;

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

function CallHold(): null {
  callHeld = useDictating();

  return null;
}

function standMicrophone(): void {
  handState({});
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("navigator", {
    ...navigator,
    platform: navigator.platform,
    userAgent: navigator.userAgent,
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
}

test("leaving a kept page while dictating stops the microphone, sends nothing to transcribe, and lets a call start", async () => {
  const transcribed: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.DICTATION_TRANSCRIBE) transcribed.push(request.payload);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  standMicrophone();

  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() =>
      root?.render(
        withQueryClient(
          createElement(
            "div",
            null,
            createElement(CallHold),
            createElement(KeptPane, { shown, children: createElement(Composer) }),
          ),
        ),
      ),
    );

  draw(true);
  await settleQueries();
  act(() => dictation?.start());
  await settleQueries();
  assert.equal(microphone.live, true);
  assert.equal(callHeld, true);

  draw(false);
  await settleQueries();

  assert.equal(microphone.live, false);
  assert.equal(callHeld, false);
  assert.deepEqual(transcribed, []);
});

function Box({ held }: { held: boolean }): React.JSX.Element {
  const box = useMessageBox({
    draft: { get: () => "", subscribe: () => ({ unsubscribe: () => undefined }) },
    setDraft: () => undefined,
    placeholder: "Message",
    label: "Message",
    maxLength: 2000,
    held,
    onSubmit: () => undefined,
  });

  return createElement(MessageBox<never>, { box, send: { label: "Send", empty: true } });
}

async function drawBox(held = false): Promise<HTMLElement> {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  installEditorLayout();
  await Effect.runPromise(editorBundleLanded);
  act(() => root?.render(withQueryClient(createElement(Box, { held }))));
  await settleQueries();
  composerEditor(host);

  return host;
}

const CONTROL_SHIFT_V = { code: "KeyV", ctrlKey: true, shiftKey: true } as const;

const COMMAND_SHIFT_V = { code: "KeyV", metaKey: true, shiftKey: true } as const;

test("⌃⇧V in a composer starts dictating and pressed again transcribes, and ⇧⌘V is left to paste", async () => {
  const transcribed: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.DICTATION_TRANSCRIBE) transcribed.push(request.payload);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  standMicrophone();
  const host = await drawBox();

  assert.equal(pressInComposer(host, "V", COMMAND_SHIFT_V).defaultPrevented, false);
  await settleQueries();
  assert.equal(microphone.live, false);

  assert.equal(pressInComposer(host, "V", CONTROL_SHIFT_V).defaultPrevented, true);
  await settleQueries();
  assert.equal(microphone.live, true);

  pressInComposer(host, "V", { ...CONTROL_SHIFT_V, repeat: true });
  await settleQueries();
  assert.equal(microphone.live, true);

  pressInComposer(host, "V", CONTROL_SHIFT_V);
  await vi.waitFor(() => assert.equal(transcribed.length, 1));
  assert.equal(microphone.live, false);
});

test("Ctrl+Shift+V is left to paste on Windows and Linux", async () => {
  const restore = installCommandKey(COMMAND_KEY.CONTROL);

  try {
    standMicrophone();
    const host = await drawBox();

    assert.equal(pressInComposer(host, "V", CONTROL_SHIFT_V).defaultPrevented, false);
    await settleQueries();
    assert.equal(microphone.live, false);
  } finally {
    restore();
  }
});

test("⌃⇧V pressed again while the microphone is still opening calls it off", async () => {
  standMicrophone();
  const opening = Promise.withResolvers<void>();
  const { mediaDevices } = navigator;
  const open = mediaDevices.getUserMedia.bind(mediaDevices);
  vi.spyOn(mediaDevices, "getUserMedia").mockImplementation(async (asked) => {
    await opening.promise;

    return open(asked);
  });
  const host = await drawBox();

  pressInComposer(host, "V", CONTROL_SHIFT_V);
  await settleQueries();
  assert.notEqual(host.querySelector(".dictation-strip"), null);

  pressInComposer(host, "V", CONTROL_SHIFT_V);
  opening.resolve();
  await settleQueries();

  assert.equal(host.querySelector(".dictation-strip"), null);
  assert.equal(microphone.live, false);
});

test("⌃⇧V opens no microphone in a held composer", async () => {
  standMicrophone();
  const host = await drawBox(true);

  pressInComposer(host, "V", CONTROL_SHIFT_V);
  await settleQueries();

  assert.equal(microphone.live, false);
  assert.equal(host.querySelector(".dictation-strip"), null);
});

test("the speech button starts, stops, and waits on dictation, and Cancel stands while it transcribes", async () => {
  const answer = Promise.withResolvers<{ status: typeof FAKE_ANSWER.REFUSED; reason: string }>();

  fakeActs({ act: () => answer.promise });
  standMicrophone();
  const host = await drawBox();

  const named = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);

  const drawn = () => host.querySelector(".speech-input")?.getAttribute("data-state");

  assert.equal(drawn(), "idle");
  act(() => named("Dictate")?.click());
  await settleQueries();
  assert.equal(drawn(), "listening");
  assert.equal(microphone.live, true);

  act(() => named("Done")?.click());
  await vi.waitFor(() => assert.equal(drawn(), "processing"));
  assert.equal(microphone.live, false);
  assert.equal(named("Transcribing")?.disabled, true);
  assert.notEqual(named("Cancel"), null);

  answer.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
  await vi.waitFor(() => assert.equal(drawn(), "idle"));
});
