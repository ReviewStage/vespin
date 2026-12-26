import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  AttachmentTrigger,
} from "@repo/ui";
import type { ComponentProps } from "react";

export function SampleAttachment({
  onOpen,
  removeDisabled,
  ...attachment
}: Omit<ComponentProps<typeof Attachment>, "children"> & {
  onOpen?: (() => void) | undefined;
  removeDisabled?: boolean | undefined;
}): React.JSX.Element {
  return (
    <Attachment {...attachment}>
      <AttachmentTrigger onOpen={onOpen}>
        <AttachmentPreview />
        <AttachmentInfo />
      </AttachmentTrigger>
      <AttachmentRemove disabled={removeDisabled} />
    </Attachment>
  );
}
