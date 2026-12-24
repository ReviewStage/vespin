import {
  UNASSIGNED_MARK,
  UNASSIGNED_MARK_BOX,
  UNASSIGNED_MARK_LINE_WIDTH,
  UNASSIGNED_RING_PATH_LENGTH,
  UNASSIGNED_SEAT_OPACITY,
} from "@repo/brand/task-status-marks";
import { identityInitials, identityLetter } from "@repo/features/workspace-tile";
import {
  Children,
  type ComponentPropsWithRef,
  type CSSProperties,
  cloneElement,
  type HTMLAttributes,
  isValidElement,
  type ReactNode,
  useState,
  useSyncExternalStore,
} from "react";
import { ReplayPrivate } from "../../session-replay-marks.js";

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
} as const;

export type AvatarOutline = (typeof AVATAR_OUTLINE)[keyof typeof AVATAR_OUTLINE];

export const AVATAR_STATUS = {
  ONLINE: "online",
  AWAY: "away",
  BUSY: "busy",
} as const;

export type AvatarStatus = (typeof AVATAR_STATUS)[keyof typeof AVATAR_STATUS];

export const AVATAR_KIND = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type AvatarKind = (typeof AVATAR_KIND)[keyof typeof AVATAR_KIND];

const ONE_LETTER_SIZES: ReadonlySet<AvatarSize> = new Set([
  AVATAR_SIZE.MARK,
  AVATAR_SIZE.INLINE,
  AVATAR_SIZE.GLYPH,
]);

interface MarkStyle extends CSSProperties {
  "--ui-avatar-pixel"?: string;
}

type AvatarProps = Omit<ComponentPropsWithRef<"span">, "children" | "id" | "color"> & {
  name?: string;
  id?: string;
  src?: string | undefined;
  size?: AvatarSize;
  outline?: AvatarOutline;
  status?: AvatarStatus | undefined;
  kind?: AvatarKind;
  color?: string;
  working?: boolean;
  glyph?: ReactNode;
  tiled?: boolean;
  branded?: boolean;
  decorative?: boolean;
  edged?: boolean;
  blank?: boolean;
  lazy?: boolean;
  onFail?: () => void;
};

function noChange(): () => void {
  return () => {};
}

export function Avatar({
  name,
  id,
  src,
  size = AVATAR_SIZE.ROW,
  outline,
  status,
  kind = AVATAR_KIND.PERSON,
  color,
  working = false,
  glyph,
  tiled = false,
  branded = false,
  decorative = false,
  edged = false,
  blank = false,
  lazy = false,
  onFail,
  className,
  style,
  ...rest
}: AvatarProps): React.JSX.Element {
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);

  const client = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );

  const agent = kind === AVATAR_KIND.AGENT;
  const drawn = glyph !== undefined;
  const who = name?.trim() ?? "";
  const key = (id ?? who).trim();
  const url = src === undefined || src === "" || failed === src ? undefined : src;
  const ready = url !== undefined && (!client || loaded === url);
  const label = who !== "" && status !== undefined ? `${who}, ${status}` : who;

  const named =
    decorative || label === "" ? { "aria-hidden": true } : { role: "img", "aria-label": label };

  const hued = !agent && !drawn && !blank && who !== "";

  const markStyle: MarkStyle =
    agent && color ? { "--ui-avatar-pixel": color, ...style } : { ...style };

  return (
    <span
      className={["ui-avatar", className].filter(Boolean).join(" ")}
      data-slot="avatar"
      data-size={size}
      data-outline={outline ?? (agent ? AVATAR_OUTLINE.SQUARE : AVATAR_OUTLINE.CIRCLE)}
      data-kind={kind}
      data-hue={hued ? hueOf(key) : undefined}
      data-ready={ready ? "" : undefined}
      data-working={agent && working ? "" : undefined}
      data-glyph={drawn ? "" : undefined}
      data-tiled={drawn && tiled ? "" : undefined}
      data-branded={drawn && branded ? "" : undefined}
      data-edged={edged ? "" : undefined}
      data-blank={blank ? "" : undefined}
      {...named}
      style={markStyle}
      {...rest}
    >
      <span className="ui-avatar__face" data-slot="avatar-face">
        {blank ? null : (
          <StandIn agent={agent} glyph={glyph} seed={key || kind} name={who} size={size} />
        )}
        {url === undefined ? null : (
          <img
            className="ui-avatar__img"
            src={url}
            alt=""
            referrerPolicy="no-referrer"
            loading={lazy ? "lazy" : undefined}
            draggable={false}
            onLoad={() => setLoaded(url)}
            onError={() => {
              setFailed(url);
              onFail?.();
            }}
            ref={(img) => {
              if (img?.complete && img.naturalWidth > 0) setLoaded(url);
            }}
          />
        )}
      </span>
      {status === undefined ? null : (
        <span className="ui-avatar__status" data-status={status} aria-hidden="true" />
      )}
    </span>
  );
}

function StandIn({
  agent,
  glyph,
  seed,
  name,
  size,
}: {
  agent: boolean;
  glyph: ReactNode;
  seed: string;
  name: string;
  size: AvatarSize;
}): React.JSX.Element {
  if (glyph !== undefined) {
    return (
      <span
        data-slot="avatar-glyph"
        className="ui-avatar__glyph grid size-full grid-cols-1 place-items-center *:size-avatar-glyph-share"
      >
        {glyph}
      </span>
    );
  }

  return agent ? <Mark cells={pattern(seed)} /> : <Initials name={name} size={size} />;
}

const GROUP_ELEMENT = {
  DIV: "div",
  LIST: "ul",
} as const;

type AvatarGroupProps = HTMLAttributes<HTMLElement> & {
  max?: number;
  size?: AvatarSize;
  total?: number;
  list?: boolean;
  apart?: boolean;
  more?: (face: ReactNode) => ReactNode;
};

export function AvatarGroup({
  max = 4,
  size = AVATAR_SIZE.CARD,
  total = 0,
  list = false,
  apart = false,
  more: drawMore,
  className,
  children,
  ...rest
}: AvatarGroupProps): React.JSX.Element {
  const items = Children.toArray(children).filter((item) => isValidElement<AvatarProps>(item));
  const shown = items.slice(0, Math.max(1, max));
  const more = Math.max(items.length, total) - shown.length;
  const face = <span className="ui-avatar__more">{more > 99 ? "99+" : `+${more}`}</span>;
  const Group = list ? GROUP_ELEMENT.LIST : GROUP_ELEMENT.DIV;

  return (
    <Group
      role={list ? undefined : "group"}
      className={["ui-avatar__group", className].filter(Boolean).join(" ")}
      data-size={size}
      data-apart={apart ? "" : undefined}
      {...rest}
    >
      {shown.map((item) => (item.type === Avatar ? cloneElement(item, { size }) : item))}
      {more > 0 ? (drawMore?.(face) ?? face) : null}
    </Group>
  );
}

const HUE_COUNT = 8;

function hueOf(key: string): number {
  let hash = 7;

  for (const character of key) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;

  return hash % HUE_COUNT;
}

function Initials({ name, size }: { name: string; size: AvatarSize }): React.JSX.Element {
  const initials = identityInitials(name);
  const text = ONE_LETTER_SIZES.has(size) ? identityLetter(initials) : initials;

  return (
    <span
      className="ui-avatar__initials"
      data-slot="avatar-fallback"
      dir="auto"
      aria-hidden="true"
      data-letter={text || undefined}
    >
      {text === "" ? (
        <svg
          className="ui-avatar__anon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 21C19.713 17.269 16.729 14.315 12.995 14.066L12 14C11.645 14.01 11.313 14.023 11.001 14.038C7.3 14.219 4.284 17.306 4 21" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      ) : (
        <ReplayPrivate>{text}</ReplayPrivate>
      )}
    </span>
  );
}

const WAVE = [0, 120, 240, 120, 240, 360, 240, 360, 480];

const PATTERN_FLOOR = 5;

function pattern(id: string): readonly number[] {
  let hash = 0;

  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;

  for (let turn = 0; turn < 64; turn++) {
    const bits = (hash >> (turn % 26)) & 63;

    const cells = [0, 1, 2].flatMap((row) => {
      const edge = (bits >> (row * 2)) & 1;

      return [edge, (bits >> (row * 2 + 1)) & 1, edge];
    });

    if (cells.filter(Boolean).length >= PATTERN_FLOOR) return cells;

    hash = (hash * 1103515245 + 12345) >>> 0;
  }

  return [1, 0, 1, 0, 1, 0, 1, 0, 1];
}

function Mark({ cells }: { cells: readonly number[] }): React.JSX.Element {
  return (
    <span className="ui-avatar__mark" aria-hidden="true">
      {cells.map((on, index) => (
        <i
          key={index}
          data-on={on === 1 ? "" : undefined}
          style={{ animationDelay: `${WAVE[index] ?? 0}ms` }}
        />
      ))}
    </span>
  );
}

export const UNASSIGNED_WORDS = "Unassigned";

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
    <span
      className="ui-avatar"
      data-slot="avatar"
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
    </span>
  );
}
