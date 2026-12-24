import {
  UNASSIGNED_MARK,
  UNASSIGNED_MARK_BOX,
  UNASSIGNED_MARK_LINE_WIDTH,
  UNASSIGNED_RING_PATH_LENGTH,
  UNASSIGNED_SEAT_OPACITY,
} from "@repo/brand/task-status-marks";
import { identityHue, identityInitials, identityLetter } from "@repo/features/workspace-tile";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { UserIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import {
  Avatar as ShadcnAvatar,
  AvatarFallback as ShadcnAvatarFallback,
} from "../../shadcn/avatar.js";

export const AVATAR_SIZE = {
  MARK: "mark",
  INLINE: "inline",
  GLYPH: "glyph",
  STACK: "stack",
  ROW: "row",
  ACCOUNT: "account",
  CARD: "card",
  PAGE: "page",
  MASTHEAD: "masthead",
  PORTRAIT: "portrait",
} as const;

export type AvatarSize = (typeof AVATAR_SIZE)[keyof typeof AVATAR_SIZE];

export const AVATAR_OUTLINE = {
  CIRCLE: "circle",
  SQUARE: "square",
  TILE: "tile",
} as const;

export type AvatarOutline = (typeof AVATAR_OUTLINE)[keyof typeof AVATAR_OUTLINE];

const PICTURE = {
  LOADING: "loading",
  LOADED: "loaded",
  FAILED: "failed",
} as const;

type Picture = (typeof PICTURE)[keyof typeof PICTURE];

const SIZE_CLASS: Record<AvatarSize, string> = {
  [AVATAR_SIZE.MARK]: "size-avatar-mark text-[length:calc(var(--spacing-avatar-mark)*0.5)]",
  [AVATAR_SIZE.INLINE]: "size-avatar-inline text-[length:calc(var(--spacing-avatar-inline)*0.5)]",
  [AVATAR_SIZE.GLYPH]: "size-avatar-glyph text-[length:calc(var(--spacing-avatar-glyph)*0.5)]",
  [AVATAR_SIZE.STACK]: "size-avatar-stack text-[length:calc(var(--spacing-avatar-stack)*0.425)]",
  [AVATAR_SIZE.ROW]: "size-avatar-row text-[length:calc(var(--spacing-avatar-row)*0.425)]",
  [AVATAR_SIZE.ACCOUNT]:
    "size-avatar-account text-[length:calc(var(--spacing-avatar-account)*0.4)]",
  [AVATAR_SIZE.CARD]: "size-avatar-card text-[length:calc(var(--spacing-avatar-card)*0.375)]",
  [AVATAR_SIZE.PAGE]: "size-avatar-page text-[length:calc(var(--spacing-avatar-page)*0.35)]",
  [AVATAR_SIZE.MASTHEAD]:
    "size-avatar-masthead text-[length:calc(var(--spacing-avatar-masthead)*0.35)]",
  [AVATAR_SIZE.PORTRAIT]:
    "size-avatar-portrait text-[length:calc(var(--spacing-avatar-portrait)*0.35)]",
};

const ONE_LETTER_SIZES: ReadonlySet<AvatarSize> = new Set([
  AVATAR_SIZE.MARK,
  AVATAR_SIZE.INLINE,
  AVATAR_SIZE.GLYPH,
]);

const OUTLINE_CLASS: Record<AvatarOutline, string> = {
  [AVATAR_OUTLINE.CIRCLE]: "rounded-full",
  [AVATAR_OUTLINE.SQUARE]: "rounded-avatar-square",
  [AVATAR_OUTLINE.TILE]: "rounded-avatar-square",
};

const HUE_CLASS: ReadonlyMap<number, string> = new Map([
  [1, "bg-identity-1 text-identity-ink-1"],
  [2, "bg-identity-2 text-identity-ink-2"],
  [3, "bg-identity-3 text-identity-ink-3"],
  [4, "bg-identity-4 text-identity-ink-4"],
  [5, "bg-identity-5 text-identity-ink-5"],
  [6, "bg-identity-6 text-identity-ink-6"],
]);

const GLYPH_FRAME = "ui-avatar-glyph grid size-full place-items-center";

const GLYPH_BOX = `${GLYPH_FRAME} *:size-avatar-glyph-share`;

const ANONYMOUS_BOX = `${GLYPH_FRAME} *:size-avatar-anonymous-share *:stroke-[1.8]`;

export const AVATAR_STATUS = {
  ONLINE: "online",
  AWAY: "away",
  BUSY: "busy",
} as const;

export type AvatarStatus = (typeof AVATAR_STATUS)[keyof typeof AVATAR_STATUS];

const STATUS_CLASS: Record<AvatarStatus, string> = {
  [AVATAR_STATUS.ONLINE]: "bg-complete",
  [AVATAR_STATUS.AWAY]: "bg-attention",
  [AVATAR_STATUS.BUSY]: "bg-danger",
};

interface Look {
  readonly size: AvatarSize;
  readonly outline: AvatarOutline;
  readonly glyph: boolean;
  readonly tiled: boolean;
  readonly branded: boolean;
  readonly edged: boolean;
  readonly blank: boolean;
  readonly shown: boolean;
  readonly hue: number | undefined;
}

function groundClass({ glyph, tiled, branded, blank, shown, hue }: Look): string {
  if (hue !== undefined) return HUE_CLASS.get(hue) ?? "";

  if (glyph && branded) return "bg-avatar-tile text-avatar-ink";

  if (glyph && tiled)
    return "bg-surface bg-linear-to-b from-surface to-avatar-tile-low text-inherit";

  if (glyph) return "bg-transparent text-inherit";

  if (blank) return "bg-transparent text-muted-foreground";

  if (shown)
    return "bg-secondary transition-colors duration-(--ui-duration-quick) ease-plain text-muted-foreground";

  return "bg-secondary text-muted-foreground";
}

function edgeClass({ glyph, tiled, branded, edged, shown }: Look): string {
  const framed = glyph ? tiled || branded : edged || shown;

  return framed ? "after:rounded-inherit after:shadow-avatar-edge" : "after:content-none";
}

function discClass(look: Look): string {
  return `ui-avatar ${SIZE_CLASS[look.size]} ${OUTLINE_CLASS[look.outline]} ${groundClass(look)} ${edgeClass(look)} leading-none`;
}

interface AvatarProps {
  name: string;
  id?: string;
  src?: string | undefined;
  size?: AvatarSize;
  outline?: AvatarOutline;
  glyph?: ReactNode;
  tiled?: boolean;
  branded?: boolean;
  decorative?: boolean;
  edged?: boolean;
  blank?: boolean;
  lazy?: boolean;
  status?: AvatarStatus | undefined;
  onFail?: () => void;
}

export const UNASSIGNED_WORDS = "Unassigned";

function standIn(glyph: ReactNode, letter: string): ReactNode {
  if (glyph !== undefined) return <span className={GLYPH_BOX}>{glyph}</span>;

  if (letter !== "") return <ReplayPrivate>{letter}</ReplayPrivate>;

  return (
    <span className={ANONYMOUS_BOX}>
      <UserIcon />
    </span>
  );
}

function noChange(): () => void {
  return () => {};
}

function alreadyLoaded(img: HTMLImageElement | null): boolean {
  return img !== null && img.complete && img.naturalWidth > 0;
}

function AvatarDisc({
  name,
  id = name,
  src,
  size = AVATAR_SIZE.ROW,
  outline = AVATAR_OUTLINE.CIRCLE,
  glyph,
  tiled = false,
  branded = false,
  decorative = false,
  edged = false,
  blank = false,
  lazy = false,
  status,
  onFail,
}: AvatarProps): React.JSX.Element {
  const [picture, setPicture] = useState<Picture>(PICTURE.LOADING);
  const url = picture === PICTURE.FAILED ? undefined : src;
  const shown = url !== undefined && picture === PICTURE.LOADED;
  const initials = identityInitials(name);
  const letter = ONE_LETTER_SIZES.has(size) ? identityLetter(initials) : initials;
  const label = status === undefined ? name : `${name}, ${status}`;

  const named =
    decorative || letter === "" ? { "aria-hidden": true } : { role: "img", "aria-label": label };

  const lettered = !shown && !blank && glyph === undefined && letter !== "";

  const client = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );

  const hue = lettered ? identityHue(id) : undefined;

  const look = {
    size,
    outline,
    glyph: glyph !== undefined,
    tiled,
    branded,
    edged,
    blank,
    shown,
    hue,
  };

  return (
    <ShadcnAvatar
      className={discClass(look)}
      data-size={size}
      data-outline={outline}
      data-glyph={glyph === undefined ? undefined : "true"}
      data-edged={edged ? "true" : undefined}
      data-blank={blank ? "true" : undefined}
      data-tiled={glyph !== undefined && tiled ? "true" : undefined}
      data-branded={glyph !== undefined && branded ? "true" : undefined}
      data-hue={hue}
      {...named}
    >
      {shown || blank ? null : (
        <ShadcnAvatarFallback
          data-letter={glyph === undefined && letter !== "" ? letter : undefined}
        >
          {standIn(glyph, letter)}
        </ShadcnAvatarFallback>
      )}
      {url === undefined ? null : (
        <img
          data-slot="avatar-image"
          className="ui-avatar-picture absolute inset-0 size-full rounded-inherit object-cover transition-opacity duration-(--ui-duration-quick) ease-plain data-[loaded=false]:opacity-0"
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          loading={lazy ? "lazy" : undefined}
          draggable={false}
          data-loaded={client ? String(shown) : undefined}
          ref={(img) => {
            if (picture === PICTURE.LOADING && alreadyLoaded(img)) setPicture(PICTURE.LOADED);
          }}
          onLoad={() => setPicture(PICTURE.LOADED)}
          onError={() => {
            setPicture(PICTURE.FAILED);
            onFail?.();
          }}
        />
      )}
      {status === undefined ? null : (
        <span
          className={`ui-avatar-status absolute z-1 size-avatar-status rounded-disc shadow-actor-for-ring ${STATUS_CLASS[status]} ${outline === AVATAR_OUTLINE.CIRCLE ? "end-0 bottom-0" : "-end-ui-2 -bottom-ui-2"}`}
          data-status={status}
          aria-hidden="true"
        />
      )}
    </ShadcnAvatar>
  );
}

export function Avatar(props: AvatarProps): React.JSX.Element {
  return <AvatarDisc key={props.src ?? ""} {...props} />;
}

const [RING] = UNASSIGNED_MARK.RING;
const [HEAD, SHOULDERS] = UNASSIGNED_MARK.SEAT;

export function UnassignedAvatar({
  size = AVATAR_SIZE.ROW,
  decorative = false,
}: {
  size?: AvatarSize;
  decorative?: boolean;
}): React.JSX.Element {
  return (
    <ShadcnAvatar
      className={`ui-avatar ${SIZE_CLASS[size]} rounded-full bg-transparent text-muted-foreground after:content-none leading-none`}
      data-size={size}
      data-unassigned="true"
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": UNASSIGNED_WORDS })}
    >
      <svg
        className="ui-avatar-unassigned absolute inset-0 size-full"
        viewBox={`0 0 ${UNASSIGNED_MARK_BOX} ${UNASSIGNED_MARK_BOX}`}
        aria-hidden="true"
      >
        <circle
          className="ui-avatar-unassigned-ring"
          cx={String(RING.cx)}
          cy={String(RING.cy)}
          r={String(RING.r)}
          pathLength={String(UNASSIGNED_RING_PATH_LENGTH)}
          fill="none"
          stroke="currentColor"
          strokeWidth={String(UNASSIGNED_MARK_LINE_WIDTH)}
          strokeDasharray={RING.dash.join(" ")}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <g
          className="ui-avatar-unassigned-seat"
          fill="currentColor"
          opacity={String(UNASSIGNED_SEAT_OPACITY)}
        >
          <circle cx={String(HEAD.cx)} cy={String(HEAD.cy)} r={String(HEAD.r)} />
          <path d={SHOULDERS.d} />
        </g>
      </svg>
    </ShadcnAvatar>
  );
}
