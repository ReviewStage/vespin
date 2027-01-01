import { productEventFromWire } from "@repo/features/analytics";
import { PICTURE_FAILURE } from "@repo/features/picture-failure";
import {
  PLAYBACK_KIND,
  PLAYBACK_PHASE,
  PLAYBACK_TOLD,
  type PlaybackFail,
  type PlaybackTold,
  playbackWatch,
} from "@repo/features/playback-health";
import { expect, it, vi } from "vitest";
import { countPlayback } from "./playback-count.js";
import { playbackReporter, playbackTeller } from "./playback-reports.js";
import { sampleHeard } from "./sample-heard.js";

const SIGNED = "https://vespin.dev/api/files/board.mp3?token=secret-token";

const BUILD = { app_build: "1204" };

const FAIL: PlaybackFail = {
  told: PLAYBACK_TOLD.FAIL,
  kind: PLAYBACK_KIND.AUDIO_CLIP,
  phase: PLAYBACK_PHASE.LOAD,
  failure: PICTURE_FAILURE.DECODE,
};

const STATUS = {
  playing: false,
  isLoaded: true,
  isBuffering: false,
  didJustFinish: false,
  error: null,
};

type Sentry = Parameters<typeof playbackReporter>[0];

function reporter() {
  const addBreadcrumb = vi.fn();
  const captureException = vi.fn<Sentry["captureException"]>(() => "event");

  return {
    addBreadcrumb,
    captureException,
    report: playbackReporter({ addBreadcrumb, captureException }),
  };
}

function counted(told: PlaybackTold) {
  const count = vi.fn();
  countPlayback(count, told, BUILD);
  const [name, properties] = count.mock.calls[0] ?? [];

  return { name, at: 1, properties };
}

it("captures a failure once a launch, and leaves a breadcrumb alone for an unreached network", () => {
  const { addBreadcrumb, captureException, report } = reporter();

  report(FAIL);
  report(FAIL);
  report({ ...FAIL, failure: PICTURE_FAILURE.NETWORK });

  expect(addBreadcrumb).toHaveBeenCalledTimes(3);
  expect(captureException.mock.calls.map(([, hint]) => hint.captureContext)).toEqual([
    {
      level: "warning",
      fingerprint: ["ios.playback", "audio_clip", "load", "decode"],
      tags: { playback_kind: "audio_clip", playback_phase: "load", playback_failure: "decode" },
    },
  ]);
});

it("leaves a video that did not load to the picture report, and keeps one that failed later", () => {
  const { addBreadcrumb, captureException, report } = reporter();
  const video = { ...FAIL, kind: PLAYBACK_KIND.VIDEO };

  report(video);
  expect(addBreadcrumb).not.toHaveBeenCalled();
  report({ ...video, phase: PLAYBACK_PHASE.PLAY });
  expect(captureException).toHaveBeenCalledTimes(1);
});

it("leaves a breadcrumb for a play that stalled, and none for one that did not", () => {
  const { addBreadcrumb, captureException, report } = reporter();
  const end = { told: PLAYBACK_TOLD.END, kind: PLAYBACK_KIND.AUDIO_CLIP, stalls: 0, stallMs: 0 };

  report(end);
  report({ ...end, stalls: 2, stallMs: 812.4 });
  expect(addBreadcrumb.mock.calls).toEqual([
    [
      {
        category: "playback",
        level: "warning",
        message: "Playback stalled: audio_clip",
        data: { stalls: 2, stall_ms: 812 },
      },
    ],
  ]);
  expect(captureException).not.toHaveBeenCalled();
});

it("tells no failure while the app is away, and reads the rest through the network", () => {
  let active = false;
  const told: PlaybackTold[] = [];

  const tell = playbackTeller({
    active: () => active,
    failureOf: () => PICTURE_FAILURE.NETWORK,
    tell: (next) => told.push(next),
  });

  tell(FAIL);
  active = true;
  tell(FAIL);
  expect(told).toEqual([{ ...FAIL, failure: "network" }]);
});

it("counts each part in buckets the wire accepts, and refuses an address", () => {
  const ready = counted({
    told: PLAYBACK_TOLD.READY,
    kind: PLAYBACK_KIND.VIDEO,
    bufferMs: 1234,
  });

  const end = counted({
    told: PLAYBACK_TOLD.END,
    kind: PLAYBACK_KIND.AUDIO_CLIP,
    stalls: 4,
    stallMs: 612,
  });

  const fail = counted(FAIL);

  expect(ready.properties).toEqual({ playback_kind: "video", buffer_ms: 1000, ...BUILD });
  expect(end.properties).toEqual({
    playback_kind: "audio_clip",
    stalls: 3,
    stall_ms: 500,
    ...BUILD,
  });

  for (const event of [ready, end, fail]) expect(productEventFromWire(event)).toEqual(event);

  expect(
    productEventFromWire({ ...fail, properties: { ...fail.properties, source: SIGNED } }),
  ).toEqual(fail);
  expect(
    productEventFromWire({ ...fail, properties: { ...fail.properties, playback_failure: SIGNED } }),
  ).toBeUndefined();
  expect(
    productEventFromWire({ ...ready, properties: { ...ready.properties, buffer_ms: 1234 } }),
  ).toBeUndefined();
});

it("sends neither Sentry nor PostHog the signed address a voice sample's error quotes", () => {
  const { addBreadcrumb, captureException, report } = reporter();
  const events: unknown[] = [];

  const watch = playbackWatch(PLAYBACK_KIND.VOICE_SAMPLE, (told) => {
    report(told);
    events.push(counted(told));
  });

  watch.heard(sampleHeard({ ...STATUS, error: `${SIGNED} in /var/mobile/board.mp3` }));

  const [error, hint] = captureException.mock.calls[0] ?? [];
  const sent = [String(error), JSON.stringify([hint, addBreadcrumb.mock.calls, events])].join();
  expect(sent).toContain("voice_sample");
  expect(sent).not.toMatch(/secret-token|https?:|board\.mp3|\/var/u);
});

it("reads a voice sample's wait, its play, and its finish", () => {
  const read = (next: Partial<typeof STATUS>) => {
    const { state, playing } = sampleHeard({ ...STATUS, ...next });

    return [state, playing];
  };

  expect(read({ isLoaded: false })).toEqual(["loading", false]);
  expect(read({ isBuffering: true })).toEqual(["loading", false]);
  expect(read({ playing: true })).toEqual(["ready", true]);
  expect(read({ playing: true, isBuffering: true, didJustFinish: true })).toEqual(["ready", false]);
});
