import { isForwardablePageKey, pageKeySchema } from "@repo/features/page-keys";
import { Option, Schema } from "effect";
import { type RefObject, useEffect } from "react";

const readKey = Schema.decodeUnknownOption(pageKeySchema);

export function useFrameKeys(frame: RefObject<HTMLIFrameElement | null>): void {
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const element = frame.current;
      const framed = element?.contentWindow;

      if (element === null || framed === null || framed === undefined || event.source !== framed) {
        return;
      }

      if (document.activeElement !== element) return;
      const answer = readKey(event.data);

      if (Option.isNone(answer) || !isForwardablePageKey(answer.value)) return;
      const { key, code, altKey, ctrlKey, metaKey, shiftKey, repeat } = answer.value;

      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          code,
          altKey,
          ctrlKey,
          metaKey,
          shiftKey,
          repeat,
          bubbles: true,
          cancelable: true,
        }),
      );
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame]);
}
