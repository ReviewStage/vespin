import {
  type PagePictures,
  pagePicturePressSchema,
  pagePicturesOf,
} from "@repo/features/page-picture";
import { PortalFence } from "@repo/ui";
import { Option, Schema } from "effect";
import { type RefObject, useEffect, useState } from "react";
import { AttachmentViewer } from "./attachment-viewer.js";

const readPress = Schema.decodeUnknownOption(pagePicturePressSchema);

export function FramePictures({
  frame,
}: {
  frame: RefObject<HTMLIFrameElement | null>;
}): React.JSX.Element | null {
  const [viewing, setViewing] = useState<PagePictures | undefined>(undefined);

  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const press = readPress(event.data);

      if (Option.isNone(press) || navigator.userActivation?.isActive !== true) return;
      const pictures = pagePicturesOf(press.value);

      if (pictures === undefined) return;
      setViewing(pictures);
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame]);

  if (viewing === undefined) return null;

  return (
    <PortalFence>
      <AttachmentViewer
        files={viewing.files}
        at={viewing.at}
        onAt={(at) => setViewing({ ...viewing, at })}
        onClose={() => setViewing(undefined)}
      />
    </PortalFence>
  );
}
