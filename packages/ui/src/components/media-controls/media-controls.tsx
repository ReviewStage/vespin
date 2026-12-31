import type { KeyPress } from "../../shortcut-keys.js";
import { isTypingKey } from "../../typing-target.js";
import { BUTTON_SIZE, Button, type ButtonVariant } from "../button/button.js";
import { Menu, riseAboveEnd, type useMenu } from "../menu/menu.js";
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

const MEDIA_SPEEDS: readonly number[] = [0.5, 0.75, NORMAL_SPEED, 1.25, 1.5, 1.75, 2];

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

function speedBy(speed: number, by: number): number {
  const at = MEDIA_SPEEDS.indexOf(speed);
  const from = at === -1 ? MEDIA_SPEEDS.indexOf(NORMAL_SPEED) : at;

  return MEDIA_SPEEDS[Math.min(MEDIA_SPEEDS.length - 1, Math.max(0, from + by))] ?? NORMAL_SPEED;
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

export function keyElsewhere(event: React.KeyboardEvent<HTMLElement>): boolean {
  return (
    isTypingKey(event) ||
    (event.target instanceof Node && !event.currentTarget.contains(event.target)) ||
    (event.target instanceof Element && event.target.closest('[role="menu"]') !== null)
  );
}

export function mediaKey(
  event: React.KeyboardEvent<HTMLElement>,
  media: HTMLMediaElement | null,
  onAct?: ((act: MediaKeyAct) => void) | undefined,
): void {
  if (media === null || modifiedKey(event) || keyElsewhere(event)) return;
  const onButton = event.target instanceof HTMLButtonElement;
  const seek = SEEK_KEYS.get(event.key);
  const speed = SPEED_KEYS.get(event.key);

  if (TOGGLE_KEYS.has(event.key) && !(onButton && event.key === " ")) {
    if (!event.repeat) toggleOf(media);
  } else if (seek !== undefined) {
    const from = media.currentTime;
    media.currentTime = Math.min(endOf(media), Math.max(0, from + seek));

    if (media.currentTime !== from) onAct?.({ kind: MEDIA_KEY_ACT.JUMP, seconds: seek });
  } else if (event.key === END_KEYS.START || event.key === END_KEYS.END) {
    media.currentTime = event.key === END_KEYS.START ? 0 : endOf(media);
  } else if (speed !== undefined) {
    const next = speedBy(media.playbackRate, speed);

    if (next !== media.playbackRate) onAct?.({ kind: MEDIA_KEY_ACT.SPEED, speed: next });
    setSpeed(media, next);
  } else {
    return;
  }

  claimKey(event);
}

export function SpeedMenu({
  menu,
  speed,
  variant,
  onChoose,
}: {
  menu: ReturnType<typeof useMenu>;
  speed: number;
  variant: ButtonVariant;
  onChoose: (speed: number) => void;
}): React.JSX.Element {
  return (
    <>
      <Tooltip label={SPEED_LABEL.SPEED_HINT} fixedCopy>
        <Button
          label={`${SPEED_LABEL.SPEED}: ${speedText(speed)}`}
          variant={variant}
          size={BUTTON_SIZE.COMPACT}
          {...menu.trigger(riseAboveEnd)}
        >
          {speedText(speed)}
        </Button>
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <Menu
          label={SPEED_LABEL.SPEED}
          menu={menu.drawn}
          openOnChecked
          groups={[
            MEDIA_SPEEDS.toReversed().map((each) => ({
              label: speedText(each),
              checked: each === speed,
              onSelect: () => onChoose(each),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
}
