import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { ManagerFaceColor } from "@repo/features/manager-face";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import {
  MANAGER_BACKGROUND_KIND,
  type ManagerBackground,
  type ManagerPhotoBackground,
} from "@repo/wire/agents";
import { useId } from "react";
import { useDrawnDark } from "../drawn-dark.js";
import { useFeatureFlag } from "../feature-flags.js";
import { MANAGER_FACE_TEXT_CLASS } from "../manager-face/manager-face.js";
import { useManagerPhoto } from "../manager-photo.js";

const PHOTO_BLUR = 8;
const PHOTO_SATURATION = 1.6;

const PHOTO_TONES = {
  DARK: { offset: 0.04, amplitude: 0.166, exponent: 0.6 },
  LIGHT: { offset: 0.785, amplitude: 0.215, exponent: 0.8 },
} as const;

const ROOM = { WIDTH: 948, HEIGHT: 784 } as const;

export function useManagerBackground(
  background: ManagerBackground | null | undefined,
): ManagerBackground | undefined {
  const drawn = useFeatureFlag(FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS) === true;

  return drawn ? (background ?? undefined) : undefined;
}

function Aurora(): React.JSX.Element {
  const id = useId();
  const glow = `${id}glow`;
  const ribbon = `${id}ribbon`;

  return (
    <svg
      className="block size-full"
      viewBox={`0 0 ${ROOM.WIDTH} ${ROOM.HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter id={glow} x="-40%" y="-60%" width="180%" height="220%">
          <feGaussianBlur colorInterpolationFilters="sRGB" stdDeviation="70" />
        </filter>
        <filter id={ribbon} x="-40%" y="-60%" width="180%" height="220%">
          <feGaussianBlur colorInterpolationFilters="sRGB" stdDeviation="38" />
        </filter>
      </defs>
      <g filter={`url(#${glow})`}>
        <ellipse data-hue="own" cx="95" cy="94" rx="341" ry="188" />
        <ellipse data-hue="after" cx="900" cy="329" rx="284" ry="267" />
        <ellipse data-hue="before" cx="284" cy="784" rx="398" ry="172" />
      </g>
      <g filter={`url(#${ribbon})`}>
        <path
          data-hue="before"
          d="M-142 206C60 260 170 250 330 196S640 130 800 178S1000 250 1090 214V312C960 350 860 290 740 272S460 300 330 316S40 350 -142 300Z"
        />
        <path
          data-hue="after"
          d="M-142 444C20 400 160 330 330 352S600 470 770 452S1010 360 1090 372V462C980 470 880 540 740 548S480 450 330 440S30 500 -142 532Z"
        />
        <path
          data-hue="own"
          d="M-142 548C20 560 150 610 310 604S600 520 760 528S1000 590 1090 580V652C980 670 880 616 740 610S460 690 310 684S20 640 -142 624Z"
        />
      </g>
    </svg>
  );
}

export function ManagerPhoto({
  agentId,
  background,
  className,
  filter,
}: {
  agentId: string;
  background: ManagerPhotoBackground;
  className: string;
  filter?: string | undefined;
}): React.JSX.Element | null {
  const photo = useManagerPhoto(agentId, background);

  if (photo.kind !== PICTURE_STATE.READY) return null;

  return (
    <ReplayPrivate>
      <img className={className} style={{ filter }} src={photo.url} alt="" />
    </ReplayPrivate>
  );
}

function ChatPhoto({
  agentId,
  background,
}: {
  agentId: string;
  background: ManagerPhotoBackground;
}): React.JSX.Element {
  const id = useId();
  const tone = useDrawnDark() ? PHOTO_TONES.DARK : PHOTO_TONES.LIGHT;
  const asUploaded = background.dark === background.light;

  return (
    <>
      {asUploaded ? (
        <svg className="absolute size-0" aria-hidden="true" focusable="false">
          <filter id={id} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={PHOTO_BLUR} />
            <feColorMatrix type="saturate" values={String(PHOTO_SATURATION)} />
            <feComponentTransfer>
              <feFuncR type="gamma" {...tone} />
              <feFuncG type="gamma" {...tone} />
              <feFuncB type="gamma" {...tone} />
              <feFuncA type="linear" slope="0" intercept="1" />
            </feComponentTransfer>
          </filter>
        </svg>
      ) : null}
      <ManagerPhoto
        agentId={agentId}
        background={background}
        className="block size-full object-cover"
        filter={asUploaded ? `url(#${id})` : undefined}
      />
    </>
  );
}

export function ManagerChatBackground({
  agentId,
  background,
  color,
}: {
  agentId: string;
  background: ManagerBackground;
  color: ManagerFaceColor;
}): React.JSX.Element {
  return (
    <div
      className={`manager-chat-background ${MANAGER_FACE_TEXT_CLASS[color]}`}
      data-kind={background.kind}
      aria-hidden="true"
    >
      {background.kind === MANAGER_BACKGROUND_KIND.AURORA ? <Aurora /> : null}
      {background.kind === MANAGER_BACKGROUND_KIND.PHOTO ? (
        <ChatPhoto agentId={agentId} background={background} />
      ) : null}
    </div>
  );
}
