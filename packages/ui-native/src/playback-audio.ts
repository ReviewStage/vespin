import {
  type NativeModule,
  requireNativeModule,
  type SharedObject,
  useReleasingSharedObject,
} from "expo";
import type { VideoPlayer } from "expo-video";

declare class PlaybackAudio extends SharedObject {
  constructor(player: VideoPlayer);
}

declare class PlaybackAudioModule extends NativeModule {
  readonly PlaybackAudio: typeof PlaybackAudio;
}

const playbackAudio = () => requireNativeModule<PlaybackAudioModule>("PlaybackAudio");

export function usePlaybackAudio(player: VideoPlayer): void {
  useReleasingSharedObject(() => new (playbackAudio().PlaybackAudio)(player), [player]);
}
