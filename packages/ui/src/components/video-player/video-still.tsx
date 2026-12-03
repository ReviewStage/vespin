import { useBlobUrl } from "./video-player.js";

export function VideoStill({
  dataUrl,
  className,
}: {
  dataUrl: string;
  className: string;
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
    />
  );
}
