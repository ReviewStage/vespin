import { useBlobUrl } from "./video-player.js";

const DATA_SCHEME = "data:";

function Still({ url, className }: { url: string; className: string }): React.JSX.Element {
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

function HeldStill({
  dataUrl,
  className,
}: {
  dataUrl: string;
  className: string;
}): React.JSX.Element | null {
  const url = useBlobUrl(dataUrl);

  if (url === undefined) return null;

  return <Still url={url} className={className} />;
}

export function VideoStill({
  dataUrl,
  className,
}: {
  dataUrl: string;
  className: string;
}): React.JSX.Element | null {
  return dataUrl.startsWith(DATA_SCHEME) ? (
    <HeldStill dataUrl={dataUrl} className={className} />
  ) : (
    <Still url={dataUrl} className={className} />
  );
}
