import { expect, test } from "vitest";
import {
  SCREEN_SHARE_FAILURE,
  SCREEN_SHARE_STAGE,
  type ShareFailed,
  type ShareTrack,
  screenShare,
  shareFailureOf,
} from "./screen-share.js";

class StandInTrack implements ShareTrack {
  contentHint = "";
  stopped = false;
  readonly #ended = new Set<() => void>();

  stop(): void {
    this.stopped = true;
  }

  getSettings() {
    return { displaySurface: "window" };
  }

  addEventListener(_type: "ended", listener: () => void): void {
    this.#ended.add(listener);
  }

  endFromBrowser(): void {
    for (const listener of [...this.#ended]) listener();
  }
}

type Picked = StandInTrack | Error;

async function settled(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function sharing(picks: Picked[]) {
  const sent: (StandInTrack | null)[] = [];
  const failed: ShareFailed[] = [];
  let shared = 0;
  let stopped = 0;

  const share = screenShare<StandInTrack, string>({
    capture: async () => {
      const picked = picks.shift();

      if (picked === undefined || picked instanceof Error) throw picked;

      return { track: picked, preview: "preview" };
    },
    sender: () => ({
      replaceTrack: async (track) => {
        sent.push(track);
      },
    }),
    onChange: () => undefined,
    onShared: () => {
      shared += 1;
    },
    onStopped: () => {
      stopped += 1;
    },
    onFailed: (failure) => failed.push(failure),
  });

  return { share, sent, failed, shared: () => shared, stopped: () => stopped };
}

test("a picked window goes to the call with text kept sharp, and is told as shared", async () => {
  const window = new StandInTrack();
  const call = sharing([window]);
  call.share.start();
  await settled();

  expect(call.share.state()).toEqual({
    stage: SCREEN_SHARE_STAGE.SHARING,
    surface: "window",
    preview: "preview",
  });
  expect(call.sent).toEqual([window]);
  expect(window.contentHint).toBe("detail");
  expect(call.shared()).toBe(1);
});

test("the browser's own Stop ends the share, and the call stops sending video", async () => {
  const window = new StandInTrack();
  const call = sharing([window]);
  call.share.start();
  await settled();
  window.endFromBrowser();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.IDLE);
  expect(call.sent).toEqual([window, null]);
  expect(call.stopped()).toBe(1);
});

test.each([
  {
    error: new DOMException("Permission denied", "NotAllowedError"),
    failed: { failure: SCREEN_SHARE_FAILURE.CANCELED, name: "NotAllowedError" },
  },
  {
    error: new DOMException("Permission denied by system", "NotAllowedError"),
    failed: { failure: SCREEN_SHARE_FAILURE.OS_BLOCKED, name: "NotAllowedError" },
  },
  {
    error: new DOMException("Could not start video source", "NotReadableError"),
    failed: { failure: SCREEN_SHARE_FAILURE.FAILED, name: "NotReadableError" },
  },
  {
    error: new Error("Safari — invoices.pdf"),
    failed: { failure: SCREEN_SHARE_FAILURE.FAILED, name: "Error" },
  },
])(
  "a failed pick reports only its closed failure and the error's name ($failed.failure)",
  ({ error, failed }) => {
    expect(shareFailureOf(error)).toEqual(failed);
  },
);

test("a canceled picker shares nothing and leaves the call as it was", async () => {
  const call = sharing([new DOMException("Permission denied", "NotAllowedError")]);
  call.share.start();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.IDLE);
  expect(call.sent).toEqual([]);
  expect(call.failed.map(({ failure }) => failure)).toEqual([SCREEN_SHARE_FAILURE.CANCELED]);
});
