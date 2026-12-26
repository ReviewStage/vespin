import type { SystemCallsNative } from "@repo/features/system-calls";
import { type NativeModule, requireNativeModule } from "expo";

type VoiceAudioEvents = {
  readonly onCallMuted: (event: { readonly callId: string; readonly muted: boolean }) => void;
  readonly onCallHeld: (event: { readonly callId: string; readonly held: boolean }) => void;
  readonly onCallEnded: (event: { readonly callId: string }) => void;
};

declare class VoiceAudioModule extends NativeModule<VoiceAudioEvents> {
  preferSpeaker(): void;
}

export const voiceAudioModule = requireNativeModule<
  VoiceAudioModule & (SystemCallsNative | { readonly startCall?: undefined })
>("VoiceAudio");
