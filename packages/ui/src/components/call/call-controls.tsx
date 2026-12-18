import { PRODUCT_NAME } from "@repo/features/product-name";
import { CALL_AGENT_WORD, CALL_CONTROL_LABEL, TALK_LABEL } from "@repo/features/voice-call-words";
import { useEffect, useRef } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import {
  MicrophoneIcon,
  MicrophoneOffIcon,
  SpeakerIcon,
  SpeakerOffIcon,
  WaveformIcon,
} from "../../icons/lucide-glyphs.js";
import { useMotionHeld } from "../../use-motion-held.js";
import {
  BUTTON_CORNERS,
  BUTTON_TYPE,
  BUTTON_VARIANT,
  type ButtonCorners,
  IconButton,
} from "../button/button.js";
import { SPINNER_SIZE, SpinnerRing } from "../spinner/spinner.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

const AGENT_WORKING_LABEL = `${PRODUCT_NAME} is working on it`;

const CALL_CONTROLS_LABEL = `Call with ${PRODUCT_NAME}`;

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
  BLOCKED: "blocked",
  STARTING: "starting",
  SHARING: "sharing",
} as const;

export type CallShareState = (typeof CALL_SHARE_STATE)[keyof typeof CALL_SHARE_STATE];

export const CALL_SHARE_SURFACE = {
  WINDOW: "window",
  SCREEN: "screen",
  TAB: "tab",
} as const;

export type CallShareSurface = (typeof CALL_SHARE_SURFACE)[keyof typeof CALL_SHARE_SURFACE];

export interface CallShareSource {
  readonly surface: CallShareSurface;
  readonly name: string | undefined;
  readonly preview: MediaStream | undefined;
}

export type CallShare =
  | {
      readonly state: typeof CALL_SHARE_STATE.IDLE;
      readonly onShare: () => void;
    }
  | {
      readonly state: typeof CALL_SHARE_STATE.BLOCKED;
      readonly onShare: () => void;
      readonly onOpenSettings: () => void;
    }
  | {
      readonly state: typeof CALL_SHARE_STATE.STARTING;
      readonly source: CallShareSource;
      readonly onStop: () => void;
    }
  | {
      readonly state: typeof CALL_SHARE_STATE.SHARING;
      readonly source: CallShareSource;
      readonly onStop: () => void;
      readonly onChange?: (() => void) | undefined;
      readonly onPopOut?: (() => void) | undefined;
    };

export type CallShareLive = Extract<
  CallShare,
  { readonly state: typeof CALL_SHARE_STATE.STARTING | typeof CALL_SHARE_STATE.SHARING }
>;

export function callShareLive(share: CallShare | undefined): CallShareLive | undefined {
  if (share === undefined) return undefined;

  return share.state === CALL_SHARE_STATE.STARTING || share.state === CALL_SHARE_STATE.SHARING
    ? share
    : undefined;
}

export const CALL_SHARE_LABEL = {
  SHARE: "Share a window",
  STOP: "Stop sharing",
  STARTING: "Starting to share",
} as const;

export interface CallStatus {
  readonly stageWord: string | undefined;
  readonly agent: { readonly action: string | undefined } | undefined;
}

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

export function TalkButton({
  disabled = false,
  onPress,
}: {
  disabled?: boolean | undefined;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={TALK_LABEL.TALK} fixedCopy>
      <IconButton
        icon={<WaveformIcon />}
        variant={BUTTON_VARIANT.INK}
        corners={BUTTON_CORNERS.ROUND}
        label={TALK_LABEL.TALK}
        type={BUTTON_TYPE.BUTTON}
        disabled={disabled}
        onClick={onPress}
      />
    </Tooltip>
  );
}

export function CallMute({
  device,
  muted,
  corners = BUTTON_CORNERS.ROUND,
  levels,
  onPress,
}: {
  device: CallDevice;
  muted: boolean;
  corners?: ButtonCorners | undefined;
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
          corners={corners}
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

export function CallShareButton({
  share,
  corners = BUTTON_CORNERS.ROUND,
}: {
  share: CallShare;
  corners?: ButtonCorners | undefined;
}): React.JSX.Element {
  const live = callShareLive(share);
  const sharing = share.state === CALL_SHARE_STATE.SHARING;
  const starting = share.state === CALL_SHARE_STATE.STARTING;
  const label = live === undefined ? CALL_SHARE_LABEL.SHARE : CALL_SHARE_LABEL.STOP;

  return (
    <Tooltip label={starting ? CALL_SHARE_LABEL.STARTING : label}>
      <IconButton
        variant={BUTTON_VARIANT.QUIET}
        corners={corners}
        icon={
          starting ? (
            <SpinnerRing size={SPINNER_SIZE.INLINE} />
          ) : sharing ? (
            <GLYPH.SCREEN_SHARE_OFF />
          ) : (
            <GLYPH.SCREEN_SHARE />
          )
        }
        label={label}
        pressed={sharing}
        onClick={"onShare" in share ? share.onShare : share.onStop}
      />
    </Tooltip>
  );
}

export function CallComposerControls({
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
    <fieldset
      className="ui-call-composer-controls m-0 flex min-w-0 flex-none items-center gap-tight-gap border-0 p-0"
      aria-label={CALL_CONTROLS_LABEL}
    >
      <CallMute
        device={CALL_DEVICE.SPEAKER}
        corners={BUTTON_CORNERS.SQUARE}
        muted={speaker.muted}
        levels={levels}
        onPress={speaker.onPress}
      />
      <CallMute
        device={CALL_DEVICE.MICROPHONE}
        corners={BUTTON_CORNERS.SQUARE}
        muted={microphone.muted}
        levels={levels}
        onPress={microphone.onPress}
      />
      {share === undefined ? null : (
        <CallShareButton share={share} corners={BUTTON_CORNERS.SQUARE} />
      )}
      <EndCallButton onPress={onEnd} />
    </fieldset>
  );
}

const BAR =
  "ui-call-bar @container/ui-call-bar mx-auto my-0 flex max-w-page-measure flex-wrap items-center gap-x-block-gap gap-y-control-gap";

const STATUS =
  "ui-call-bar-status flex min-w-0 flex-1 items-center text-caption whitespace-nowrap text-muted-foreground @max-[210px]/ui-call-bar:basis-full";

const AGENT_ACTION = "ui-call-bar-agent-action font-mono";

const CONTROLS =
  "ui-call-bar-controls ml-auto flex flex-none items-center gap-control-gap @max-[280px]/ui-call-bar:gap-tight-gap";

const MUTES = "ui-call-bar-mutes flex flex-none items-center gap-tight-gap";

function CallStatusLine({
  status,
  titled,
}: {
  status: CallStatus | undefined;
  titled: boolean;
}): React.JSX.Element {
  const agent = status?.agent;
  const stageWord = status?.stageWord;

  if (stageWord !== undefined || agent === undefined) {
    return (
      <span className={STATUS}>
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate>
          {stageWord}
        </Text>
      </span>
    );
  }

  return (
    <span className={STATUS}>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        truncate
        title={titled ? agent.action : undefined}
      >
        {agent.action === undefined ? (
          CALL_AGENT_WORD.THINKING
        ) : (
          <>
            {CALL_AGENT_WORD.WORKING} · <span className={AGENT_ACTION}>{agent.action}</span>
          </>
        )}
      </Text>
      <VisuallyHidden role="status">{AGENT_WORKING_LABEL}</VisuallyHidden>
    </span>
  );
}

export function CallBar({
  status,
  microphone,
  speaker,
  levels,
  share,
  onEnd,
  titled = false,
}: {
  status: CallStatus | undefined;
  microphone: CallMuteState;
  speaker: CallMuteState;
  levels?: CallLevels | undefined;
  share?: CallShare | undefined;
  onEnd: () => void;
  titled?: boolean | undefined;
}): React.JSX.Element {
  return (
    <footer className={BAR}>
      <CallStatusLine status={status} titled={titled} />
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
