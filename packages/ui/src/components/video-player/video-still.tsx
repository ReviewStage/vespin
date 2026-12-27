import { useBlobUrl } from "./video-player.js";

const DATA_SCHEME = "data:";

interface StillProps {
  className: string;
  onError?: (() => void) | undefined;
}

function Still({ url, className, onError }: StillProps & { url: string }): React.JSX.Element {
  return (
    <video
      className={`pointer-events-none ${className}`}
      src={url}
      muted
      playsInline
      preload="metadata"
      tabIndex={-1}
      aria-hidden="true"
      onError={onError}
    />
  );
}

function HeldStill({
  dataUrl,
  ...props
}: StillProps & { dataUrl: string }): React.JSX.Element | null {
  const url = useBlobUrl(dataUrl);

  if (url === undefined) return null;

  return <Still url={url} {...props} />;
}

export function VideoStill({
  dataUrl,
  ...props
}: StillProps & { dataUrl: string }): React.JSX.Element | null {
  return dataUrl.startsWith(DATA_SCHEME) ? (
    <HeldStill dataUrl={dataUrl} {...props} />
  ) : (
    <Still url={dataUrl} {...props} />
  );
}
