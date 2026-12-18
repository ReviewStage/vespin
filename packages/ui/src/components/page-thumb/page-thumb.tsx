import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { CARD_CORNER, CARD_ELEMENT, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { EDGE_CLIP_ELEMENT, EDGE_CLIP_LAYOUT, EdgeClip } from "../edge-clip/edge-clip.js";
import { VideoStill } from "../video-player/video-still.js";

export const PAGE_THUMB_SIZE = {
  CARD: "card",
  ROW: "row",
} as const;

export type PageThumbSize = (typeof PAGE_THUMB_SIZE)[keyof typeof PAGE_THUMB_SIZE];

export const PAGE_THUMB_FIT = {
  COVER: "cover",
  CONTAIN: "contain",
} as const;

export type PageThumbFit = (typeof PAGE_THUMB_FIT)[keyof typeof PAGE_THUMB_FIT];

const FIT_CLASS: Record<PageThumbFit, string> = {
  [PAGE_THUMB_FIT.COVER]: "object-cover",
  [PAGE_THUMB_FIT.CONTAIN]: "object-scale-down",
};

const SIZE_CLASS: Record<PageThumbSize, string> = {
  [PAGE_THUMB_SIZE.CARD]: "block",
  [PAGE_THUMB_SIZE.ROW]: "inline-block h-page-thumb-row",
};

export interface PageThumbFrame {
  title: string;
  src: string;
  sandbox: string;
  lazy?: boolean | undefined;
}

function StreamFrame({
  stream,
  fit,
}: {
  stream: MediaStream;
  fit: PageThumbFit;
}): React.JSX.Element {
  const video = useRef<HTMLVideoElement>(null);
  const [drawnFrom, setDrawnFrom] = useState<MediaStream | undefined>(undefined);

  useEffect(() => {
    const element = video.current;

    if (element === null) return;
    element.srcObject = stream;

    return () => {
      element.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={video}
      className={`ui-page-thumb-image pointer-events-none size-full ${FIT_CLASS[fit]} opacity-0 transition-opacity duration-(--ui-duration-hover) ease-motion-exit data-[drawn=true]:opacity-100`}
      data-drawn={String(drawnFrom === stream)}
      muted
      autoPlay
      playsInline
      disablePictureInPicture
      tabIndex={-1}
      aria-hidden="true"
      onLoadedData={() => setDrawnFrom(stream)}
    />
  );
}

export function PageThumb({
  size = PAGE_THUMB_SIZE.CARD,
  fit = PAGE_THUMB_FIT.COVER,
  frame,
  frameRef,
  image,
  video,
  stream,
  glyph,
  onMediaError,
}: {
  size?: PageThumbSize;
  fit?: PageThumbFit;
  frame?: PageThumbFrame | undefined;
  frameRef?: Ref<HTMLIFrameElement> | undefined;
  image?: string | undefined;
  video?: string | undefined;
  stream?: MediaStream | undefined;
  glyph?: ReactNode;
  onMediaError?: (() => void) | undefined;
}): React.JSX.Element {
  const [loadedFrom, setLoadedFrom] = useState<string | undefined>(undefined);

  return (
    <Card
      as={CARD_ELEMENT.SPAN}
      look={CARD_LOOK.TINT}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={[
        "ui-page-thumb group/page-thumb relative aspect-[16/10] flex-none text-muted-foreground",
        SIZE_CLASS[size],
        glyph === undefined ? "" : "[&_svg]:size-control-icon",
      ]
        .filter((part) => part !== "")
        .join(" ")}
      data-size={size}
      data-loaded={String(frame !== undefined && loadedFrom === frame.src)}
      data-missing={glyph === undefined ? undefined : ""}
    >
      <EdgeClip as={EDGE_CLIP_ELEMENT.SPAN} layout={EDGE_CLIP_LAYOUT.FILL}>
        {image === undefined ? null : (
          <img
            className={`ui-page-thumb-image size-full ${FIT_CLASS[fit]}`}
            src={image}
            alt=""
            draggable={false}
            onError={onMediaError}
          />
        )}
        {video === undefined ? null : (
          <VideoStill
            dataUrl={video}
            className={`ui-page-thumb-image size-full ${FIT_CLASS[fit]}`}
            onError={onMediaError}
          />
        )}
        {stream === undefined ? null : <StreamFrame stream={stream} fit={fit} />}
        {frame === undefined ? null : (
          <iframe
            ref={frameRef}
            className="ui-page-thumb-frame pointer-events-none absolute top-0 left-0 h-[400%] w-[400%] origin-top-left scale-25 border-0 opacity-0 transition-opacity duration-(--ui-duration-hover) ease-motion-exit group-data-[loaded=true]/page-thumb:opacity-100"
            title={frame.title}
            src={frame.src}
            sandbox={frame.sandbox}
            allow=""
            referrerPolicy="no-referrer"
            loading={frame.lazy === true ? "lazy" : undefined}
            tabIndex={-1}
            aria-hidden="true"
            onLoad={() => setLoadedFrom(frame.src)}
          />
        )}
        {glyph}
      </EdgeClip>
    </Card>
  );
}
