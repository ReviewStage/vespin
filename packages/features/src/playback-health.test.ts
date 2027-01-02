import { expect, it } from "vitest";
import {
  PLAYBACK_KIND,
  PLAYBACK_STATE,
  type PlaybackTold,
  playbackWatch,
} from "./playback-health.js";

const KIND = PLAYBACK_KIND.AUDIO_CLIP;

const { LOADING, READY, FAILED } = PLAYBACK_STATE;

function watched() {
  let at = 0;
  const told: PlaybackTold[] = [];

  const watch = playbackWatch(
    KIND,
    (next) => told.push(next),
    () => at,
  );

  return {
    told,
    watch,
    after: (ms: number) => {
      at += ms;
    },
  };
}

it("times the load once and tells a play that never stalled", () => {
  const { told, watch, after } = watched();

  watch.heard({ state: LOADING, playing: false });
  after(700);
  watch.heard({ state: READY, playing: false });
  watch.heard({ state: READY, playing: true });
  after(5000);
  watch.heard({ state: READY, playing: false });

  expect(told).toEqual([
    { told: "ready", kind: KIND, bufferMs: 700 },
    { told: "end", kind: KIND, stalls: 0, stallMs: 0 },
  ]);
});

it("adds up the stalls in one play, whichever of its events comes first", () => {
  const { told, watch, after } = watched();
  watch.heard({ state: READY, playing: true });

  after(3000);
  watch.heard({ state: LOADING, playing: true });
  watch.heard({ state: LOADING, playing: false });
  after(400);
  watch.heard({ state: READY, playing: false });
  watch.heard({ state: READY, playing: true });
  after(2000);
  watch.heard({ state: LOADING, playing: true });
  after(600);
  watch.end();

  expect(told.slice(1)).toEqual([{ told: "end", kind: KIND, stalls: 2, stallMs: 1000 }]);
});

it("counts no stall for the wait a seek causes, and counts the next one", () => {
  const { told, watch, after } = watched();
  watch.heard({ state: READY, playing: true });

  watch.sought();
  after(50);
  watch.heard({ state: LOADING, playing: true });
  after(900);
  watch.heard({ state: READY, playing: true });
  after(4000);
  watch.heard({ state: LOADING, playing: true });
  after(300);
  watch.heard({ state: READY, playing: true });
  watch.end();

  expect(told.slice(1)).toEqual([{ told: "end", kind: KIND, stalls: 1, stallMs: 300 }]);
});

it("counts no stall while nothing plays", () => {
  const { told, watch } = watched();
  watch.heard({ state: READY, playing: false });
  watch.heard({ state: LOADING, playing: false });
  watch.end();

  expect(told.map((each) => each.told)).toEqual(["ready"]);
});

it("tells a failure by its phase and closed code, never its words, and then nothing more", () => {
  const words = "https://blob.example.com/board.mp3?token=secret: The request timed out.";
  const load = watched();
  load.watch.heard({ state: FAILED, playing: false, words });
  load.watch.heard({ state: FAILED, playing: false, words });
  load.watch.heard({ state: READY, playing: true });
  load.watch.end();
  expect(load.told).toEqual([{ told: "fail", kind: KIND, phase: "load", failure: "timeout" }]);

  const play = watched();
  play.watch.heard({ state: READY, playing: true });
  play.watch.heard({ state: FAILED, playing: false, words: "/var/mobile/board.mp3" });
  expect(play.told.slice(1)).toEqual([
    { told: "end", kind: KIND, stalls: 0, stallMs: 0 },
    { told: "fail", kind: KIND, phase: "play", failure: "unknown" },
  ]);
});

it("ends the play and leaves the load untimed once the app is in the background", () => {
  const loading = watched();
  loading.watch.away();
  loading.after(60_000);
  loading.watch.heard({ state: READY, playing: false });
  expect(loading.told).toEqual([]);

  const stalled = watched();
  stalled.watch.heard({ state: READY, playing: true });
  stalled.watch.heard({ state: LOADING, playing: false });
  stalled.after(200);
  stalled.watch.away();
  stalled.after(60_000);
  stalled.watch.end();
  expect(stalled.told.slice(1)).toEqual([{ told: "end", kind: KIND, stalls: 1, stallMs: 200 }]);
});
