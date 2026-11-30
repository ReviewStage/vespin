/**
 * video-still.tsx -- a video's first frame drawn still, as a thumb's and a set's tile's face; kept off the barrel, since only `@repo/ui`'s own components draw it.
 */

import { useBlobUrl } from "./video-player.js";

/**
 * A video's first frame, still and inert, once its bytes are made an
 * address it may load, saying the frame's shape (width over height) as it
 * reads it: a thumb's face (`page-thumb.tsx`) and a set's tile's
 * (`picture-set.tsx`) alike.
 */
export function VideoStill({
  dataUrl,
  className,
  onDrawn,
}: {
  dataUrl: string;
  /** How it fills where it stands. */
  className: string;
  onDrawn?: ((ratio: number) => void) | undefined;
}): React.JSX.Element | null {
  const url = useBlobUrl(dataUrl);

  if (url === undefined) return null;

  return (
    <video
      className={`pointer-events-none ${className}`}
      src={url}
      muted
      playsInline
      preload="metadata"
      tabIndex={-1}
      aria-hidden="true"
      onLoadedMetadata={(event) => {
        const { videoWidth, videoHeight } = event.currentTarget;

        if (videoWidth > 0 && videoHeight > 0) onDrawn?.(videoWidth / videoHeight);
      }}
    />
  );
}
