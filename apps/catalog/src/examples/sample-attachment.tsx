import {
  Attachment,
  AttachmentComments,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  AttachmentTrigger,
} from "@repo/ui";
import type { ComponentProps } from "react";

export function SampleAttachment({
  onOpen,
  removeDisabled,
  comments,
  ...attachment
}: Omit<ComponentProps<typeof Attachment>, "children"> & {
  onOpen?: (() => void) | undefined;
  removeDisabled?: boolean | undefined;
  comments?: number | undefined;
}): React.JSX.Element {
  return (
    <Attachment {...attachment}>
      <AttachmentTrigger onOpen={onOpen}>
        <AttachmentPreview />
        <AttachmentInfo />
      </AttachmentTrigger>
      <AttachmentComments count={comments} unread />
      <AttachmentRemove disabled={removeDisabled} />
    </Attachment>
  );
}
