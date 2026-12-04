import { type NativeModule, requireNativeModule } from "expo";

declare class VoiceAudioModule extends NativeModule {
  preferSpeaker(): void;
}

export const voiceAudioModule = requireNativeModule<VoiceAudioModule>("VoiceAudio");
