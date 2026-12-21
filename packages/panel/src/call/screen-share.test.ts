import { expect, test } from "vitest";
import {
  SCREEN_SHARE_FAILURE,
  SCREEN_SHARE_STAGE,
  SCREEN_SHARE_STOPPED_BY,
  type ShareFailed,
  type ShareTrack,
  screenShare,
  shareFailureOf,
  shareSenderOf,
} from "./screen-share.js";

class StandInTrack implements ShareTrack {
  contentHint = "";
  readyState = "live";
  stopped = false;
  readonly #surface: string;
  readonly #ended = new Set<() => void>();

  constructor(surface = "window") {
    this.#surface = surface;
  }

  stop(): void {
    this.stopped = true;
    this.readyState = "ended";
  }

  getSettings() {
    return { displaySurface: this.#surface };
  }

  addEventListener(_type: "ended", listener: () => void): void {
    this.#ended.add(listener);
  }

  removeEventListener(_type: "ended", listener: () => void): void {
    this.#ended.delete(listener);
  }

  endFromBrowser(): void {
    this.readyState = "ended";

    for (const listener of [...this.#ended]) listener();
  }
}

type Picked = StandInTrack | Error;

async function settled(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function sharing(picks: Picked[], sending: () => Promise<void> = async () => undefined) {
  const sent: (StandInTrack | null)[] = [];
  const shared: [string, boolean][] = [];
  const stopped: [string, number][] = [];
  const failed: ShareFailed[] = [];
  let now = 0;

  const share = screenShare<StandInTrack, string>({
    capture: async () => {
      const picked = picks.shift();

      if (picked === undefined || picked instanceof Error) throw picked;

      return { track: picked, preview: "preview" };
    },
    sender: () => ({
      send: async (track) => {
        sent.push(track);

        if (track !== null) await sending();
      },
    }),
    now: () => now,
    onChange: () => undefined,
    onShared: (surface, changed) => shared.push([surface, changed]),
    onStopped: (by, milliseconds) => stopped.push([by, milliseconds]),
    onFailed: (failure) => failed.push(failure),
  });

  return {
    share,
    sent,
    shared,
    stopped,
    failed,
    pass: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

test("a picked window goes to the call with text kept sharp, and is told as shared", async () => {
  const window = new StandInTrack();
  const call = sharing([window]);
  call.share.start();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.SHARING);
  expect(call.sent).toEqual([window]);
  expect(window.contentHint).toBe("detail");
  expect(call.shared).toEqual([["window", false]]);
});

test("the browser's own Stop ends the share as stopped by the OS, and the call stops sending video", async () => {
  const window = new StandInTrack();
  const call = sharing([window]);
  call.share.start();
  await settled();
  call.pass(90_000);
  window.endFromBrowser();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.IDLE);
  expect(call.sent).toEqual([window, null]);
  expect(call.stopped).toEqual([[SCREEN_SHARE_STOPPED_BY.OS, 90_000]]);
});

test.each([
  {
    error: new DOMException("Permission denied", "NotAllowedError"),
    failed: { failure: SCREEN_SHARE_FAILURE.DENIED, name: "NotAllowedError" },
  },
  {
    error: new DOMException("Permission denied by system", "NotAllowedError"),
    failed: { failure: SCREEN_SHARE_FAILURE.OS_BLOCKED, name: "NotAllowedError" },
  },
  {
    error: new DOMException("Could not start video source", "NotReadableError"),
    failed: { failure: SCREEN_SHARE_FAILURE.OS_BLOCKED, name: "NotReadableError" },
  },
  {
    error: new Error("Safari — invoices.pdf"),
    failed: { failure: SCREEN_SHARE_FAILURE.UNSUPPORTED, name: "Error" },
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
  expect(call.failed.map(({ failure }) => failure)).toEqual([SCREEN_SHARE_FAILURE.DENIED]);
});

test("Change keeps sharing when its picker is canceled, and swaps to what is picked otherwise", async () => {
  const window = new StandInTrack();
  const screen = new StandInTrack("monitor");
  const call = sharing([window, new DOMException("Permission denied", "NotAllowedError"), screen]);
  call.share.start();
  await settled();
  call.share.change();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.SHARING);
  expect(call.failed).toEqual([]);
  expect(window.stopped).toBe(false);

  call.share.change();
  await settled();

  expect(call.sent).toEqual([window, screen]);
  expect(window.stopped).toBe(true);
  expect(call.shared).toEqual([
    ["window", false],
    ["screen", true],
  ]);
});

test("stopping a share that is still starting stops the capture and reports no share", async () => {
  const window = new StandInTrack();
  let sent: () => void = () => undefined;

  const call = sharing(
    [window],
    () =>
      new Promise((resolve) => {
        sent = resolve;
      }),
  );

  call.share.start();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.STARTING);
  call.share.stop(SCREEN_SHARE_STOPPED_BY.MEMBER);
  sent();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.IDLE);
  expect(window.stopped).toBe(true);
  expect(call.shared).toEqual([]);
  expect(call.stopped).toEqual([]);
});

test("a call that ends while its picker is open lets no second picker open until the first one closes", async () => {
  const late = new StandInTrack();
  const next = new StandInTrack();
  const pickers: ((track: StandInTrack) => void)[] = [];

  const share = screenShare<StandInTrack, string>({
    capture: () =>
      new Promise((resolve) => {
        pickers.push((track) => resolve({ track, preview: "preview" }));
      }),
    sender: () => ({ send: async () => undefined }),
    now: () => 0,
    onChange: () => undefined,
    onShared: () => undefined,
    onStopped: () => undefined,
    onFailed: () => undefined,
  });

  share.start();
  share.stop(SCREEN_SHARE_STOPPED_BY.CALL_END);
  share.start();

  expect(pickers).toHaveLength(1);

  pickers[0]?.(late);
  await settled();
  share.start();
  pickers[1]?.(next);
  await settled();

  expect(late.stopped).toBe(true);
  expect(pickers).toHaveLength(2);
  expect(share.state().stage).toBe(SCREEN_SHARE_STAGE.SHARING);
});

test("a window that closes while Change hands it to the call ends the share, stopped by the OS", async () => {
  const window = new StandInTrack();
  const closing = new StandInTrack();
  let sends = 0;

  const call = sharing([window, closing], async () => {
    sends += 1;

    if (sends === 2) closing.endFromBrowser();
  });

  call.share.start();
  await settled();
  call.pass(5_000);
  call.share.change();
  await settled();

  expect(call.share.state().stage).toBe(SCREEN_SHARE_STAGE.IDLE);
  expect(call.sent).toEqual([window, closing, null]);
  expect(call.stopped).toEqual([[SCREEN_SHARE_STOPPED_BY.OS, 5_000]]);
  expect(call.shared).toEqual([["window", false]]);
});

test("Stop's detach waits for a share still capping its encodings, so the call ends up sending nothing", async () => {
  const replaced: (StandInTrack | null)[] = [];
  let capped: () => void = () => undefined;

  const sender = shareSenderOf<StandInTrack>({
    getParameters: () => ({
      transactionId: "parameters",
      encodings: [{}],
      codecs: [],
      headerExtensions: [],
      rtcp: {},
    }),
    setParameters: () =>
      new Promise((resolve) => {
        capped = resolve;
      }),
    replaceTrack: async (track) => {
      replaced.push(track);
    },
  });

  const window = new StandInTrack();
  const shared = sender.send(window);
  const detached = sender.send(null);
  await settled();
  capped();
  await Promise.all([shared, detached]);

  expect(replaced).toEqual([window, null]);
});
