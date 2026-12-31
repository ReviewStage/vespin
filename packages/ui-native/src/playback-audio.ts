import {
  type NativeModule,
  requireNativeModule,
  type SharedObject,
  useEvent,
  useReleasingSharedObject,
} from "expo";
import type { VideoPlayer } from "expo-video";
import { useEffect } from "react";

declare class PlaybackAudio extends SharedObject {
  constructor(player: VideoPlayer);
  readonly hasSound: boolean;
}

declare class PlaybackAudioModule extends NativeModule {
  readonly PlaybackAudio: typeof PlaybackAudio;
}

const playbackAudio = () => requireNativeModule<PlaybackAudioModule>("PlaybackAudio");

export function usePlaybackAudio(player: VideoPlayer): void {
  const audio = useReleasingSharedObject(
    () => new (playbackAudio().PlaybackAudio)(player),
    [player],
  );

  const { status } = useEvent(player, "statusChange", { status: player.status });

  useEffect(() => {
    if (status !== "readyToPlay") return;
    player.audioMixingMode = audio.hasSound ? "auto" : "mixWithOthers";
  }, [audio, player, status]);
}
