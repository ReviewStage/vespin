import type { KeyPress } from "../../shortcut-keys.js";
import { isTypingKey } from "../../typing-target.js";
import { BUTTON_SIZE, Button, type ButtonVariant } from "../button/button.js";
import { Tooltip } from "../tooltip/hint.js";

const SPEED_LABEL = {
  SPEED: "Playback speed",
  SPEED_HINT: "Playback speed (< slower, > faster)",
} as const;

const ARROW_SEEK_S = 5;

const TOGGLE_KEYS: ReadonlySet<string> = new Set([" ", "k", "K"]);

const SEEK_KEYS: ReadonlyMap<string, number> = new Map([
  ["ArrowLeft", -ARROW_SEEK_S],
  ["ArrowRight", ARROW_SEEK_S],
]);

const SPEED_KEYS: ReadonlyMap<string, number> = new Map([
  ["<", -1],
  [">", 1],
]);

const END_KEYS = { START: "Home", END: "End" } as const;

export const NORMAL_SPEED = 1;

export const MEDIA_SPEEDS = {
  VIDEO: [0.25, 0.5, NORMAL_SPEED, 1.5, 2],
  CLIP: [NORMAL_SPEED, 1.5, 2],
} as const satisfies Record<string, readonly number[]>;

type MediaSpeeds = (typeof MEDIA_SPEEDS)[keyof typeof MEDIA_SPEEDS];

export const MEDIA_KEY_ACT = {
  JUMP: "jump",
  SPEED: "speed",
} as const;

export type MediaKeyAct =
  | { readonly kind: typeof MEDIA_KEY_ACT.JUMP; readonly seconds: number }
  | { readonly kind: typeof MEDIA_KEY_ACT.SPEED; readonly speed: number };

export const MEDIA_PILL =
  "flex items-center gap-icon-gap rounded-tooltip border border-tooltip-edge bg-veil px-2 py-1 text-tag font-tag whitespace-nowrap tabular-nums text-on-veil [&>svg]:size-caption-leading [&>svg]:flex-none";

export function toggleOf(media: HTMLMediaElement | null): void {
  if (media === null) return;

  if (media.paused) media.play().catch(() => undefined);
  else media.pause();
}

export function endOf(media: HTMLMediaElement): number {
  return Number.isFinite(media.duration) ? media.duration : media.currentTime;
}

export function seekBy(media: HTMLMediaElement | null, seconds: number): void {
  if (media === null) return;
  media.currentTime = Math.min(endOf(media), Math.max(0, media.currentTime + seconds));
}

function speedBy(speeds: readonly number[], speed: number, by: number): number {
  const at = speeds.indexOf(speed);
  const from = at === -1 ? speeds.indexOf(NORMAL_SPEED) : at;

  return speeds[Math.min(speeds.length - 1, Math.max(0, from + by))] ?? NORMAL_SPEED;
}

export function nextSpeed(speeds: readonly number[], speed: number): number {
  return speeds[(speeds.indexOf(speed) + 1) % speeds.length] ?? NORMAL_SPEED;
}

export function setSpeed(media: HTMLMediaElement | null, speed: number): void {
  if (media === null) return;
  media.defaultPlaybackRate = speed;
  media.playbackRate = speed;
}

export function speedText(speed: number): string {
  return `${String(speed)}×`;
}

export function claimKey(event: React.KeyboardEvent<HTMLElement>): void {
  event.preventDefault();
  event.stopPropagation();
}

export function modifiedKey(event: Pick<KeyPress, "altKey" | "ctrlKey" | "metaKey">): boolean {
  return event.metaKey || event.ctrlKey || event.altKey;
}

export function mediaKey(
  event: React.KeyboardEvent<HTMLElement>,
  media: HTMLMediaElement | null,
  speeds: MediaSpeeds,
  onAct?: ((act: MediaKeyAct) => void) | undefined,
): void {
  if (media === null || modifiedKey(event) || isTypingKey(event)) return;
  const onButton = event.target instanceof HTMLButtonElement;
  const seek = SEEK_KEYS.get(event.key);
  const speed = SPEED_KEYS.get(event.key);

  if (TOGGLE_KEYS.has(event.key) && !(onButton && event.key === " ")) {
    if (!event.repeat) toggleOf(media);
  } else if (seek !== undefined) {
    const from = media.currentTime;
    seekBy(media, seek);

    if (media.currentTime !== from) onAct?.({ kind: MEDIA_KEY_ACT.JUMP, seconds: seek });
  } else if (event.key === END_KEYS.START || event.key === END_KEYS.END) {
    media.currentTime = event.key === END_KEYS.START ? 0 : endOf(media);
  } else if (speed !== undefined) {
    const next = speedBy(speeds, media.playbackRate, speed);

    if (next !== media.playbackRate) onAct?.({ kind: MEDIA_KEY_ACT.SPEED, speed: next });
    setSpeed(media, next);
  } else {
    return;
  }

  claimKey(event);
}

export function SpeedButton({
  speed,
  variant,
  onPress,
}: {
  speed: number;
  variant: ButtonVariant;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Tooltip label={SPEED_LABEL.SPEED_HINT} fixedCopy>
      <Button
        label={`${SPEED_LABEL.SPEED}: ${speedText(speed)}`}
        variant={variant}
        size={BUTTON_SIZE.COMPACT}
        onClick={onPress}
      >
        {speedText(speed)}
      </Button>
    </Tooltip>
  );
}
