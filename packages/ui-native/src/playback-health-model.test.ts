import { EventEmitter } from "node:events";
import { PLAYBACK_KIND, type PlaybackTold, playbackWatch } from "@repo/features/playback-health";
import type { VideoPlayerEvents, VideoPlayerStatus } from "expo-video";
import { expect, it } from "vitest";
import { followPlayer } from "./playback-health-model.js";

type Followed = Parameters<typeof followPlayer>[0];

function fakePlayer(status: VideoPlayerStatus) {
  const emitter = new EventEmitter();

  const addListener: Followed["addListener"] = (name, listener) => {
    emitter.on(name, listener);

    return { remove: () => emitter.off(name, listener) };
  };

  return {
    player: { status, playing: false, addListener } satisfies Followed,
    emit: <Name extends "statusChange" | "playingChange">(
      name: Name,
      payload: Parameters<VideoPlayerEvents[Name]>[0],
    ) => emitter.emit(name, payload),
    listeners: () => emitter.eventNames().length,
  };
}

function watched() {
  const told: PlaybackTold[] = [];

  const watch = playbackWatch(
    PLAYBACK_KIND.VIDEO,
    (next) => told.push(next),
    () => 0,
  );

  return { told, watch };
}

it("follows a player through its load, a stall, and its unmount, then hears nothing", () => {
  const { player, emit, listeners } = fakePlayer("loading");
  const { told, watch } = watched();
  const unfollow = followPlayer(player, watch, true);

  emit("statusChange", { status: "readyToPlay" });
  emit("playingChange", { isPlaying: true });
  emit("statusChange", { status: "loading" });
  emit("playingChange", { isPlaying: false });
  unfollow();

  expect(listeners()).toBe(0);
  emit("statusChange", { status: "error", error: { message: "Cannot Open" } });
  expect(told).toEqual([
    { told: "ready", kind: "video", bufferMs: 0 },
    { told: "end", kind: "video", stalls: 1, stallMs: 0 },
  ]);
});

it("takes a new player's ready or failed status, and waits for a kept player to load its next source", () => {
  const fresh = watched();
  followPlayer(fakePlayer("readyToPlay").player, fresh.watch, true);
  expect(fresh.told.map(({ told }) => told)).toEqual(["ready"]);

  const failed = watched();
  followPlayer(fakePlayer("error").player, failed.watch, true);
  expect(failed.told).toEqual([{ told: "fail", kind: "video", phase: "load", failure: "unknown" }]);

  const kept = watched();
  const { player, emit } = fakePlayer("readyToPlay");
  followPlayer(player, kept.watch, false);
  expect(kept.told).toEqual([]);
  emit("statusChange", { status: "error", error: { message: "Cannot Open" } });
  expect(kept.told).toEqual([{ told: "fail", kind: "video", phase: "load", failure: "decode" }]);
});
