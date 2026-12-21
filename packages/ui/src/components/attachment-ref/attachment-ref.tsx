import { type ReactNode, useState } from "react";
import { ImageIcon, PlayIcon } from "../../icons/lucide-glyphs.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";
import { VideoStill } from "../video-player/video-still.js";

const THUMB = "ui-attachment-ref-thumb size-attachment-ref-thumb rounded-ui-6 object-cover";

const THUMB_BOX =
  "ui-attachment-ref-thumb-box inline-flex size-attachment-ref-thumb items-center justify-center [&>svg]:size-[1em]";

const VIDEO_THUMB =
  "ui-attachment-ref-video relative inline-flex size-attachment-ref-thumb items-center justify-center overflow-hidden rounded-ui-6";

const PLAY_MARK =
  "absolute inline-flex size-attachment-ref-play items-center justify-center rounded-full bg-veil text-on-veil [&>svg]:size-attachment-ref-play-glyph [&>svg]:fill-current";

const PREVIEW =
  "ui-attachment-ref-preview block h-auto max-h-attachment-ref-preview w-auto max-w-attachment-ref-preview rounded-ui-6";

function ThumbBox({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={THUMB_BOX}>{children}</span>;
}

function pillGlyph({
  image,
  video,
  glyph,
  onBroken,
}: {
  image: string | undefined;
  video: string | undefined;
  glyph: ReactNode;
  onBroken: () => void;
}): ReactNode {
  if (image !== undefined) {
    return <img className={THUMB} src={image} alt="" onError={onBroken} />;
  }

  if (video !== undefined) {
    return (
      <span className={VIDEO_THUMB}>
        <VideoStill dataUrl={video} className="size-full object-cover" onError={onBroken} />
        <span className={PLAY_MARK}>
          <PlayIcon aria-hidden="true" />
        </span>
      </span>
    );
  }

  return <ThumbBox>{glyph ?? <ImageIcon />}</ThumbBox>;
}

export function AttachmentRef({
  name,
  image,
  video,
  glyph,
  onOpen,
  hint = true,
  uploading = false,
}: {
  name: string;
  image?: string | undefined;
  video?: string | undefined;
  glyph?: ReactNode;
  onOpen?: (() => void) | undefined;
  hint?: boolean | undefined;
  uploading?: boolean | undefined;
}): React.JSX.Element {
  const [broken, setBroken] = useState<string | undefined>(undefined);
  const source = image ?? video;
  const shown = source === broken ? undefined : source;
  const still = image === undefined ? shown : undefined;
  const picture = image === undefined ? undefined : shown;
  const onBroken = () => setBroken(source);

  const card =
    shown === undefined || !hint || uploading ? undefined : (
      <HoverCard data-picture-card="">
        <HoverCardHead name={name} />
        {still === undefined ? (
          <img className={PREVIEW} src={shown} alt={name} onError={onBroken} />
        ) : (
          <VideoStill dataUrl={still} className={PREVIEW} onError={onBroken} />
        )}
      </HoverCard>
    );

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      fit={INLINE_REF_FIT.FLOW}
      name={INLINE_REF_NAME.WHOLE}
      kind={glyph === undefined ? "picture" : "file"}
      label={name}
      glyph={pillGlyph({ image: picture, video: still, glyph, onBroken })}
      card={card}
      hint={hint ? undefined : false}
      onPress={uploading ? undefined : onOpen}
      pressLabel={onOpen === undefined || uploading ? undefined : `Open ${name}`}
    />
  );
}
