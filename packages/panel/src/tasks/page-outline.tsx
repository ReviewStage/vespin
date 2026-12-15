import {
  hasPageOutline,
  PAGE_OUTLINE_ACT,
  PAGE_OUTLINE_EVENT,
  PAGE_OUTLINE_TYPE,
  type PageOutlineAsk,
  type PageOutlineHeading,
  pageOutlineAnswerSchema,
} from "@repo/features/page-outline";
import { cssCustomProperties, DocumentOutline, motionHeld } from "@repo/ui";
import { Option, Schema } from "effect";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { outlineEdge, scrollbarWidth } from "./outline-edge.js";
import { settlePageSection, usePageSectionAsk } from "./page-section-ask.js";

const OUTLINE_LABEL = "Outline";

const readOutlineAnswer = Schema.decodeUnknownOption(pageOutlineAnswerSchema);

interface PageOutlineState {
  readonly headings: readonly PageOutlineHeading[];
  readonly current: string | undefined;
}

const NO_PAGE_OUTLINE: PageOutlineState = {
  headings: [],
  current: undefined,
};

interface PageOutlineControl {
  readonly headings: readonly PageOutlineHeading[];
  readonly current: string | undefined;
  readonly hasOutline: boolean;
  readonly loaded: () => void;
  readonly jump: (key: string) => void;
}

export function usePageOutline(
  frame: RefObject<HTMLIFrameElement | null>,
  pageId: string,
  resetKey: string,
): PageOutlineControl {
  const [state, setState] = useState<PageOutlineState>(NO_PAGE_OUTLINE);
  const [ready, setReady] = useState(false);
  const readyBefore = useRef(false);
  const section = usePageSectionAsk(pageId);

  const post = useCallback(
    (ask: PageOutlineAsk) => frame.current?.contentWindow?.postMessage(ask, "*"),
    [frame],
  );

  useEffect(() => {
    setState(NO_PAGE_OUTLINE);
    setReady(false);
    readyBefore.current = false;
  }, [resetKey]);

  useEffect(() => {
    if (!ready) return;

    if (section !== undefined) {
      const smooth = readyBefore.current && !motionHeld();
      post({
        type: PAGE_OUTLINE_TYPE,
        act: PAGE_OUTLINE_ACT.REVEAL,
        anchor: section.anchor,
        smooth,
      });
      settlePageSection(section);
    }

    readyBefore.current = true;
  }, [ready, section, post]);

  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const answer = readOutlineAnswer(event.data);

      if (Option.isNone(answer)) return;
      const message = answer.value;

      if (message.kind === PAGE_OUTLINE_EVENT.OUTLINE) {
        setState({
          headings: message.headings,
          current: message.current ?? undefined,
        });
      } else {
        setState((was) => ({
          ...was,
          current: message.current ?? undefined,
        }));
      }
    };

    window.addEventListener("message", hear);
    post({ type: PAGE_OUTLINE_TYPE, act: PAGE_OUTLINE_ACT.ASK });

    return () => window.removeEventListener("message", hear);
  }, [frame, post, resetKey]);

  const loaded = useCallback(() => {
    post({ type: PAGE_OUTLINE_TYPE, act: PAGE_OUTLINE_ACT.ASK });
    setReady(true);
  }, [post]);

  const jump = useCallback(
    (key: string) => {
      post({ type: PAGE_OUTLINE_TYPE, act: PAGE_OUTLINE_ACT.JUMP, key, smooth: !motionHeld() });
    },
    [post],
  );

  return {
    headings: state.headings,
    current: state.current,
    hasOutline: hasPageOutline(state.headings),
    loaded,
    jump,
  };
}

export function PageOutline({
  outline,
}: {
  outline: PageOutlineControl;
}): React.JSX.Element | null {
  const [scrollbar] = useState(() => scrollbarWidth(document));

  if (!outline.hasOutline) return null;

  return (
    <div
      className="page-outline"
      style={cssCustomProperties({ "--page-outline-edge": outlineEdge(scrollbar) })}
    >
      <DocumentOutline
        headings={outline.headings}
        current={outline.current}
        label={OUTLINE_LABEL}
        onJump={outline.jump}
      />
    </div>
  );
}
