import {
  PAGE_ZOOM_ACTUAL,
  type PageZoomKey,
  pageZoomAfter,
  pageZoomAnswerSchema,
  pageZoomPinched,
  pageZoomTell,
} from "@repo/features/page-zoom";
import { Option, Schema } from "effect";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

const readZoom = Schema.decodeUnknownOption(pageZoomAnswerSchema);

type UsePageZoomResult = {
  readonly zoom: number;
  readonly zoomBy: (key: PageZoomKey) => void;
};

export function usePageZoom(frame: RefObject<HTMLIFrameElement | null>): UsePageZoomResult {
  const [zoom, setZoom] = useState(PAGE_ZOOM_ACTUAL);
  const latest = useRef(zoom);
  useLayoutEffect(() => {
    latest.current = zoom;
  }, [zoom]);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage(pageZoomTell(zoom), "*");
  }, [frame, zoom]);
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const answer = readZoom(event.data);

      if (Option.isNone(answer)) return;
      const message = answer.value;

      if ("ask" in message) return framed.postMessage(pageZoomTell(latest.current), "*");

      if ("key" in message) return setZoom((was) => pageZoomAfter(was, message.key));
      setZoom((was) => pageZoomPinched(was, message.pinch));
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame]);

  return { zoom, zoomBy: (key) => setZoom((was) => pageZoomAfter(was, key)) };
}
