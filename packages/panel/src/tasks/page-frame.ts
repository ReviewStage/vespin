import { pageLinkPressSchema } from "@repo/features/page-link";
import { Option, Schema } from "effect";
import { type RefObject, useEffect } from "react";
import { opensAsLink, useOpenLink } from "./use-open-link.js";

const readLinkPress = Schema.decodeUnknownOption(pageLinkPressSchema);

export const PAGE_SANDBOX = "allow-scripts";

export function useFrameLinks(frame: RefObject<HTMLIFrameElement | null>): void {
  const open = useOpenLink();
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const press = readLinkPress(event.data);

      if (Option.isNone(press) || !opensAsLink(press.value.href)) return;

      if (navigator.userActivation?.isActive !== true) return;
      open(press.value.href);
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame, open]);
}
