import { type ReactNode, useState } from "react";
import { ImageIcon } from "../../icons/lucide-glyphs.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { INLINE_REF_LOOK, INLINE_REF_NAME, InlineRef } from "../inline-ref/inline-ref.js";
import { INLINE_REF_FIT } from "../inline-ref/inline-ref-fit.js";

const THUMB = "ui-attachment-ref-thumb size-attachment-ref-thumb rounded-ui-6 object-cover";

const THUMB_WAITING =
  "ui-attachment-ref-thumb-waiting inline-flex size-attachment-ref-thumb items-center justify-center [&>svg]:size-[1em]";

const PREVIEW =
  "ui-attachment-ref-preview block h-auto max-h-attachment-ref-preview w-auto max-w-attachment-ref-preview rounded-ui-6";

function WaitingThumb(): React.JSX.Element {
  return (
    <span className={THUMB_WAITING}>
      <ImageIcon />
    </span>
  );
}

function Thumb({ image }: { image: string }): React.JSX.Element {
  const [broken, setBroken] = useState<string | undefined>(undefined);

  if (broken === image) return <WaitingThumb />;

  return <img className={THUMB} src={image} alt="" onError={() => setBroken(image)} />;
}

function pillGlyph({ image, glyph }: { image: string | undefined; glyph: ReactNode }): ReactNode {
  if (image !== undefined) return <Thumb image={image} />;

  return glyph ?? <WaitingThumb />;
}

export function AttachmentRef({
  name,
  image,
  glyph,
  onOpen,
  hint = true,
  uploading = false,
}: {
  name: string;
  image?: string | undefined;
  glyph?: ReactNode;
  onOpen?: (() => void) | undefined;
  hint?: boolean | undefined;
  uploading?: boolean | undefined;
}): React.JSX.Element {
  const card =
    image === undefined || !hint || uploading ? undefined : (
      <HoverCard data-picture-card="">
        <HoverCardHead name={name} />
        <img className={PREVIEW} src={image} alt={name} />
      </HoverCard>
    );

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      fit={INLINE_REF_FIT.FLOW}
      name={INLINE_REF_NAME.WHOLE}
      kind={glyph === undefined ? "picture" : "file"}
      label={name}
      glyph={pillGlyph({ image, glyph })}
      card={card}
      hint={hint ? undefined : false}
      onPress={uploading ? undefined : onOpen}
      pressLabel={onOpen === undefined || uploading ? undefined : `Open ${name}`}
    />
  );
}
