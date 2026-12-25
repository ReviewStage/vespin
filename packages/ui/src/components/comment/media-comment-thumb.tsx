import { useState } from "react";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { EDGE_CLIP_ELEMENT, EDGE_CLIP_LAYOUT, EdgeClip } from "../edge-clip/edge-clip.js";
import { Tooltip } from "../tooltip/hint.js";
import { isBoxRegion, type MediaRegionBox } from "./media-comment-surface.js";

const DEFAULT_NATURAL_WIDTH = 1600;
const DEFAULT_NATURAL_HEIGHT = 1000;

const THUMB_MAX_WIDTH = 224;
const THUMB_MAX_HEIGHT = 88;
const THUMB_MIN_WIDTH = 44;
const THUMB_MIN_HEIGHT = 36;

export interface MediaThumbDimensions {
  readonly width: number;
  readonly height: number;
}

export interface MediaThumbLayout {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly imageLeft: number;
  readonly imageTop: number;
  readonly point?: { readonly left: number; readonly top: number } | undefined;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;

  return Math.min(max, Math.max(min, value));
}

function frameSizeForAspect(aspect: number): MediaThumbDimensions {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let height = THUMB_MAX_HEIGHT;
  let width = height * safeAspect;

  if (width > THUMB_MAX_WIDTH) {
    width = THUMB_MAX_WIDTH;
    height = width / safeAspect;
  }

  return {
    width: Math.round(clamp(width, THUMB_MIN_WIDTH, THUMB_MAX_WIDTH)),
    height: Math.round(clamp(height, THUMB_MIN_HEIGHT, THUMB_MAX_HEIGHT)),
  };
}

export function mediaRegionThumbLayout(
  natural: MediaThumbDimensions | undefined,
  region: MediaRegionBox | undefined,
): MediaThumbLayout {
  const natW =
    natural !== undefined && Number.isFinite(natural.width) && natural.width > 0
      ? natural.width
      : DEFAULT_NATURAL_WIDTH;

  const natH =
    natural !== undefined && Number.isFinite(natural.height) && natural.height > 0
      ? natural.height
      : DEFAULT_NATURAL_HEIGHT;

  if (region !== undefined && isBoxRegion(region)) {
    const x = clamp(region.x, 0, 1);
    const y = clamp(region.y, 0, 1);
    const width = clamp(region.width, 0, 1 - x);
    const height = clamp(region.height, 0, 1 - y);
    const cropW = Math.max(width * natW, 1);
    const cropH = Math.max(height * natH, 1);
    const frame = frameSizeForAspect(cropW / cropH);
    const fitRegion = Math.min(frame.width / cropW, frame.height / cropH);
    const fillFrame = Math.max(frame.width / natW, frame.height / natH);
    const scale = Math.max(fitRegion, fillFrame);
    const imageWidth = natW * scale;
    const imageHeight = natH * scale;

    const imageLeft = clamp(
      frame.width / 2 - (x + width / 2) * imageWidth,
      frame.width - imageWidth,
      0,
    );

    const imageTop = clamp(
      frame.height / 2 - (y + height / 2) * imageHeight,
      frame.height - imageHeight,
      0,
    );

    return {
      frameWidth: frame.width,
      frameHeight: frame.height,
      imageWidth,
      imageHeight,
      imageLeft,
      imageTop,
    };
  }

  const frame = frameSizeForAspect(natW / natH);
  const scale = Math.max(frame.width / natW, frame.height / natH);
  const imageWidth = natW * scale;
  const imageHeight = natH * scale;
  const imageLeft = (frame.width - imageWidth) / 2;
  const imageTop = (frame.height - imageHeight) / 2;

  const point =
    region === undefined
      ? undefined
      : {
          left: imageLeft + clamp(region.x, 0, 1) * imageWidth,
          top: imageTop + clamp(region.y, 0, 1) * imageHeight,
        };

  return {
    frameWidth: frame.width,
    frameHeight: frame.height,
    imageWidth,
    imageHeight,
    imageLeft,
    imageTop,
    point,
  };
}

const WRAPPER = "ui-media-comment-thumb-wrap mb-control-gap flex items-start";

const FRAME = `ui-media-comment-thumb ${REPLAY_PRIVATE} relative block rounded-control border border-border bg-well p-0`;

const INTERACTIVE =
  "cursor-press transition-colors duration-(--ui-duration-hover) ease-motion-exit hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fill";

export function MediaCommentThumb({
  src,
  region,
  show,
}: {
  src: string;
  region?: MediaRegionBox | undefined;
  show?: { readonly label: string; readonly onShow: () => void } | undefined;
}): React.JSX.Element {
  const [loaded, setLoaded] = useState<
    { readonly src: string; readonly width: number; readonly height: number } | undefined
  >(undefined);

  const natural = loaded?.src === src ? loaded : undefined;
  const layout = mediaRegionThumbLayout(natural, region);

  const readNatural = (element: HTMLImageElement | null) => {
    if (element === null || element.naturalWidth <= 0 || element.naturalHeight <= 0) return;

    setLoaded((was) =>
      was?.src === src && was.width === element.naturalWidth && was.height === element.naturalHeight
        ? was
        : { src, width: element.naturalWidth, height: element.naturalHeight },
    );
  };

  const frameStyle = { width: layout.frameWidth, height: layout.frameHeight };

  const content = (
    <EdgeClip as={EDGE_CLIP_ELEMENT.SPAN} layout={EDGE_CLIP_LAYOUT.FILL}>
      <img
        ref={readNatural}
        src={src}
        alt=""
        draggable={false}
        className="pointer-events-none absolute max-w-none select-none"
        style={{
          width: layout.imageWidth,
          height: layout.imageHeight,
          left: layout.imageLeft,
          top: layout.imageTop,
        }}
        onLoad={(event) => readNatural(event.currentTarget)}
      />
      {layout.point === undefined ? null : (
        <span
          aria-hidden="true"
          className="ui-media-comment-thumb-point pointer-events-none absolute size-ui-8 -translate-x-1/2 -translate-y-1/2 rounded-ui-full border border-surface bg-accent-fill shadow-menu"
          style={{ left: layout.point.left, top: layout.point.top }}
        />
      )}
    </EdgeClip>
  );

  return (
    <div className={WRAPPER}>
      {show === undefined ? (
        <div className={FRAME} style={frameStyle}>
          {content}
        </div>
      ) : (
        <Tooltip label={show.label}>
          <button
            type="button"
            className={`${FRAME} ${INTERACTIVE}`}
            style={frameStyle}
            aria-label={show.label}
            onClick={show.onShow}
          >
            {content}
          </button>
        </Tooltip>
      )}
    </div>
  );
}
