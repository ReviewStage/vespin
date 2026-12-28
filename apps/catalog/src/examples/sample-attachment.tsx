import {
  ATTACHMENT_STATE,
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  type AttachmentState,
  AttachmentTitle,
  AttachmentTrigger,
  DocumentIcon,
  PICTURE_COMMENT_MARK_PLACE,
  PictureCommentMark,
  SPINNER_SIZE,
  SpinnerRing,
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";

export function SampleAttachment({
  name,
  image,
  detail,
  state = ATTACHMENT_STATE.DONE,
  onOpen,
  openComments = 0,
  onOpenComments,
  onRetry,
  onRemove,
  removeDisabled,
}: {
  name: string;
  image?: string | undefined;
  detail?: string | undefined;
  state?: AttachmentState;
  onOpen?: (() => void) | undefined;
  openComments?: number | undefined;
  onOpenComments?: (() => void) | undefined;
  onRetry?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  removeDisabled?: boolean | undefined;
}): React.JSX.Element {
  const uploading = state === ATTACHMENT_STATE.UPLOADING;

  return (
    <Attachment
      render={<li />}
      state={state}
      className={state === ATTACHMENT_STATE.ERROR ? "max-w-full" : undefined}
    >
      {image === undefined ? (
        <AttachmentMedia>
          {uploading ? (
            <SpinnerRing size={SPINNER_SIZE.SMALL} />
          ) : state === ATTACHMENT_STATE.ERROR ? (
            <GLYPH.FAILED />
          ) : (
            <DocumentIcon />
          )}
        </AttachmentMedia>
      ) : (
        <AttachmentMedia variant="image">
          <img src={image} alt="" />
          {uploading ? (
            <UploadCover size={UPLOAD_COVER_SIZE.CHIP} state={UPLOAD_COVER_STATE.UPLOADING} />
          ) : null}
        </AttachmentMedia>
      )}
      <AttachmentContent>
        <AttachmentTitle>{name}</AttachmentTitle>
        {detail === undefined ? null : <AttachmentDescription>{detail}</AttachmentDescription>}
      </AttachmentContent>
      {onOpen === undefined ? null : (
        <AttachmentTrigger aria-label={`Open ${name}`} onClick={onOpen} />
      )}
      <PictureCommentMark
        count={openComments}
        place={PICTURE_COMMENT_MARK_PLACE.OVERHANG}
        onPress={onOpenComments}
      />
      {onRetry === undefined && onRemove === undefined ? null : (
        <AttachmentActions>
          {onRetry === undefined ? null : (
            <AttachmentAction aria-label={`Try again: ${name}`} onClick={onRetry}>
              <GLYPH.RETRY />
            </AttachmentAction>
          )}
          {onRemove === undefined ? null : (
            <AttachmentAction
              aria-label={`Remove ${name}`}
              disabled={removeDisabled}
              onClick={onRemove}
            >
              <GLYPH.CLOSE />
            </AttachmentAction>
          )}
        </AttachmentActions>
      )}
    </Attachment>
  );
}
