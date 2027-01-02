import { useEffect, useRef } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import {
  MicrophoneIcon,
  MicrophoneOffIcon,
  SpeakerIcon,
  SpeakerOffIcon,
} from "../../icons/lucide-glyphs.js";
import { useMotionHeld } from "../../use-motion-held.js";
import { BUTTON_CORNERS, BUTTON_VARIANT, IconButton } from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

const CALL_CONTROL_LABEL = {
  CALL: "Call",
  MUTE_MICROPHONE: "Mute microphone",
  UNMUTE_MICROPHONE: "Unmute microphone",
  MUTE_SPEAKER: "Mute speaker",
  UNMUTE_SPEAKER: "Unmute speaker",
  END_CALL: "End call",
} as const;

export const CALL_DEVICE = {
  MICROPHONE: "microphone",
  SPEAKER: "speaker",
} as const;

export type CallDevice = (typeof CALL_DEVICE)[keyof typeof CALL_DEVICE];

const MUTE = {
  [CALL_DEVICE.MICROPHONE]: {
    mute: CALL_CONTROL_LABEL.MUTE_MICROPHONE,
    unmute: CALL_CONTROL_LABEL.UNMUTE_MICROPHONE,
    Live: MicrophoneIcon,
    Muted: MicrophoneOffIcon,
  },
  [CALL_DEVICE.SPEAKER]: {
    mute: CALL_CONTROL_LABEL.MUTE_SPEAKER,
    unmute: CALL_CONTROL_LABEL.UNMUTE_SPEAKER,
    Live: SpeakerIcon,
    Muted: SpeakerOffIcon,
  },
} as const;

export const CALL_SHARE_STATE = {
  IDLE: "idle",
  SHARING: "sharing",
} as const;

export type CallShareState = (typeof CALL_SHARE_STATE)[keyof typeof CALL_SHARE_STATE];

export interface CallShareSource {
  readonly name: string | undefined;
  readonly preview: MediaStream | undefined;
}

export type CallShare =
  | {
      readonly state: typeof CALL_SHARE_STATE.IDLE;
      readonly onShare: () => void;
    }
  | {
      readonly state: typeof CALL_SHARE_STATE.SHARING;
      readonly source: CallShareSource;
      readonly onStop: () => void;
    };

export const CALL_SHARE_LABEL = {
  SHARE: "Share a window",
  STOP: "Stop sharing",
} as const;

export interface CallLevel {
  readonly you: number;
  readonly voice: number;
}

export type CallLevels = (draw: (level: CallLevel) => void) => () => void;

const SPEAKING_LEVEL = 0.06;

const LEVEL_PROPERTY = "--ui-call-level";

function useCallRing(device: CallDevice, muted: boolean, levels: CallLevels | undefined) {
  const ring = useRef<HTMLSpanElement>(null);
  const held = useMotionHeld();
  const silent = levels === undefined || (device === CALL_DEVICE.MICROPHONE && muted);

  useEffect(() => {
    const element = ring.current;

    if (levels === undefined || silent || element === null) return;

    const stop = levels((level) => {
      const loud = device === CALL_DEVICE.MICROPHONE ? level.you : level.voice;
      const width = held ? Number(loud > SPEAKING_LEVEL) : loud;
      element.style.setProperty(LEVEL_PROPERTY, width.toFixed(3));
    });

    return () => {
      stop();
      element.style.removeProperty(LEVEL_PROPERTY);
    };
  }, [device, held, levels, silent]);

  return ring;
}

export interface CallMuteState {
  readonly muted: boolean;
  readonly onPress: () => void;
}

export function CallButton({
  disabled = false,
  inSendPlace = false,
  onPress,
}: {
  disabled?: boolean | undefined;
  inSendPlace?: boolean | undefined;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={CALL_CONTROL_LABEL.CALL} fixedCopy>
      <IconButton
        {...(inSendPlace
          ? { variant: BUTTON_VARIANT.INK, corners: BUTTON_CORNERS.ROUND }
          : undefined)}
        icon={<GLYPH.CALL />}
        label={CALL_CONTROL_LABEL.CALL}
        disabled={disabled}
        onClick={onPress}
      />
    </Tooltip>
  );
}

export function CallMute({
  device,
  muted,
  levels,
  onPress,
}: {
  device: CallDevice;
  muted: boolean;
  levels?: CallLevels | undefined;
  onPress: () => void;
}): React.JSX.Element {
  const mute = MUTE[device];
  const label = muted ? mute.unmute : mute.mute;
  const ring = useCallRing(device, muted, levels);

  return (
    <span className="ui-call-mute flex flex-none" ref={ring}>
      <Tooltip label={label} fixedCopy>
        <IconButton
          variant={BUTTON_VARIANT.QUIET}
          corners={BUTTON_CORNERS.ROUND}
          icon={muted ? <mute.Muted /> : <mute.Live />}
          label={label}
          pressed={muted}
          onClick={onPress}
        />
      </Tooltip>
    </span>
  );
}

export function EndCallButton({ onPress }: { onPress: () => void }): React.JSX.Element {
  return (
    <Tooltip label={CALL_CONTROL_LABEL.END_CALL} fixedCopy>
      <IconButton
        variant={BUTTON_VARIANT.DANGER}
        corners={BUTTON_CORNERS.ROUND}
        icon={<GLYPH.END_CALL />}
        label={CALL_CONTROL_LABEL.END_CALL}
        onClick={onPress}
      />
    </Tooltip>
  );
}

export function CallShareButton({ share }: { share: CallShare }): React.JSX.Element {
  const sharing = share.state === CALL_SHARE_STATE.SHARING;
  const label = sharing ? CALL_SHARE_LABEL.STOP : CALL_SHARE_LABEL.SHARE;

  return (
    <Tooltip label={label}>
      <IconButton
        variant={BUTTON_VARIANT.QUIET}
        corners={BUTTON_CORNERS.ROUND}
        icon={sharing ? <GLYPH.SCREEN_SHARE_OFF /> : <GLYPH.SCREEN_SHARE />}
        label={label}
        pressed={sharing}
        onClick={sharing ? share.onStop : share.onShare}
      />
    </Tooltip>
  );
}

const BAR =
  "ui-call-bar @container/ui-call-bar mx-auto my-0 flex max-w-page-measure flex-wrap items-center gap-x-block-gap gap-y-control-gap";

const CONTROLS =
  "ui-call-bar-controls ml-auto flex flex-none items-center gap-control-gap @max-[280px]/ui-call-bar:gap-tight-gap";

const MUTES = "ui-call-bar-mutes flex flex-none items-center gap-tight-gap";

export function CallBar({
  microphone,
  speaker,
  levels,
  share,
  onEnd,
}: {
  microphone: CallMuteState;
  speaker: CallMuteState;
  levels?: CallLevels | undefined;
  share?: CallShare | undefined;
  onEnd: () => void;
}): React.JSX.Element {
  return (
    <footer className={BAR}>
      <div className={CONTROLS}>
        <div className={MUTES}>
          <CallMute
            device={CALL_DEVICE.SPEAKER}
            muted={speaker.muted}
            levels={levels}
            onPress={speaker.onPress}
          />
          <CallMute
            device={CALL_DEVICE.MICROPHONE}
            muted={microphone.muted}
            levels={levels}
            onPress={microphone.onPress}
          />
          {share === undefined ? null : <CallShareButton share={share} />}
        </div>
        <EndCallButton onPress={onEnd} />
      </div>
    </footer>
  );
}
