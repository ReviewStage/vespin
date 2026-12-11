import {
  hasPageOutline,
  PAGE_OUTLINE_ACT,
  PAGE_OUTLINE_EVENT,
  PAGE_OUTLINE_TYPE,
  type PageOutlineAsk,
  type PageOutlineHeading,
  type PageReadTime,
  pageOutlineAnswerSchema,
  pageReadTimeWords,
} from "@repo/features/page-outline";
import {
  CHIP_LOOK,
  CHIP_SIZE,
  cssCustomProperties,
  DocumentOutline,
  DocumentOutlineButton,
  IconButton,
  motionHeld,
  StaticChip,
  Tooltip,
} from "@repo/ui";
import { TableOfContentsIcon } from "@repo/ui/icons";
import { Option, Schema } from "effect";
import { type RefObject, useCallback, useEffect, useState } from "react";
import { keptFlag, keptKey, useKept } from "../use-kept.js";

const OUTLINE_LABEL = "Outline";

export const PAGE_OUTLINE_ROOM = {
  RAIL: "rail",
  BUTTON: "button",
} as const;

type PageOutlineRoom = (typeof PAGE_OUTLINE_ROOM)[keyof typeof PAGE_OUTLINE_ROOM];

const PAGE_OUTLINE_RAIL_MIN_WIDTH = 860;

const PAGE_OUTLINE_RAIL_WIDTH = {
  LEAST: 196,
  MOST: 232,
  MEASURE: 720,
} as const;

const PAGE_OUTLINE_HIDDEN = keptKey("app.pageOutlineHidden", keptFlag);

const PAGE_OUTLINE_FOLDED = keptKey("app.pageOutlineFolded", keptFlag);

const readOutlineAnswer = Schema.decodeUnknownOption(pageOutlineAnswerSchema);

interface PageOutlineState {
  readonly headings: readonly PageOutlineHeading[];
  readonly wordCount: number;
  readonly current: string | undefined;
}

const NO_PAGE_OUTLINE: PageOutlineState = {
  headings: [],
  wordCount: 0,
  current: undefined,
};

interface PageOutlineControl {
  readonly headings: readonly PageOutlineHeading[];
  readonly current: string | undefined;
  readonly hasOutline: boolean;
  readonly readTime: PageReadTime | undefined;
  readonly loaded: () => void;
  readonly jump: (key: string) => void;
}

interface PageOutlineRoomLayout {
  readonly room: PageOutlineRoom;
  readonly width: number;
}

export function pageOutlineRoomOf(availableWidth: number): PageOutlineRoomLayout {
  if (availableWidth < PAGE_OUTLINE_RAIL_MIN_WIDTH) {
    return { room: PAGE_OUTLINE_ROOM.BUTTON, width: 0 };
  }

  const spare = availableWidth - PAGE_OUTLINE_RAIL_WIDTH.MEASURE;

  const width = Math.min(
    PAGE_OUTLINE_RAIL_WIDTH.MOST,
    Math.max(PAGE_OUTLINE_RAIL_WIDTH.LEAST, Math.floor(spare * 0.6)),
  );

  return { room: PAGE_OUTLINE_ROOM.RAIL, width };
}

export function usePageOutline(
  frame: RefObject<HTMLIFrameElement | null>,
  resetKey: string,
): PageOutlineControl {
  const [state, setState] = useState<PageOutlineState>(NO_PAGE_OUTLINE);

  const post = useCallback(
    (ask: PageOutlineAsk) => frame.current?.contentWindow?.postMessage(ask, "*"),
    [frame],
  );

  useEffect(() => {
    setState(NO_PAGE_OUTLINE);
  }, [resetKey]);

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
          wordCount: message.wordCount,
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
    readTime: pageReadTimeWords(state.wordCount),
    loaded,
    jump,
  };
}

export function usePageOutlineRoom(
  row: RefObject<HTMLDivElement | null>,
  commentsOpen: boolean,
  commentsWidth: number,
): PageOutlineRoomLayout {
  const [rowWidth, setRowWidth] = useState(0);

  useEffect(() => {
    const element = row.current;

    if (element === null) return undefined;
    const measure = () => setRowWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [row]);

  const available = Math.max(0, rowWidth - (commentsOpen ? commentsWidth : 0));

  return pageOutlineRoomOf(available);
}

export function usePageOutlineHidden() {
  return useKept(PAGE_OUTLINE_HIDDEN, false);
}

export function PageReadTimePill({
  readTime,
}: {
  readTime: PageReadTime | undefined;
}): React.JSX.Element | null {
  if (readTime === undefined) return null;

  return (
    <Tooltip label={readTime.detail}>
      <StaticChip look={CHIP_LOOK.PILL} size={CHIP_SIZE.COMPACT}>
        <span className="page-view-read-time text-muted-foreground tabular-nums">
          {readTime.label}
        </span>
      </StaticChip>
    </Tooltip>
  );
}

export function PageOutlineToggle({
  outline,
  room,
  hidden,
  onToggleHidden,
}: {
  outline: PageOutlineControl;
  room: PageOutlineRoom;
  hidden: boolean;
  onToggleHidden: () => void;
}): React.JSX.Element | null {
  if (!outline.hasOutline) return null;

  if (room === PAGE_OUTLINE_ROOM.BUTTON) {
    return (
      <DocumentOutlineButton
        headings={outline.headings}
        current={outline.current}
        label={OUTLINE_LABEL}
        onJump={outline.jump}
      />
    );
  }

  const label = hidden ? "Show outline" : "Hide outline";

  return (
    <Tooltip label={label}>
      <IconButton
        icon={<TableOfContentsIcon aria-hidden="true" />}
        label={label}
        pressed={!hidden}
        aria-expanded={!hidden}
        onClick={onToggleHidden}
      />
    </Tooltip>
  );
}

export function PageOutlineRail({
  outline,
  width,
}: {
  outline: PageOutlineControl;
  width: number;
}): React.JSX.Element | null {
  const [folded, setFolded] = useKept(PAGE_OUTLINE_FOLDED, false);

  if (!outline.hasOutline || width <= 0) return null;

  return (
    <aside
      className="page-outline-rail"
      aria-label={OUTLINE_LABEL}
      style={cssCustomProperties({ "--page-outline-width": `${width}px` })}
    >
      <DocumentOutline
        headings={outline.headings}
        current={outline.current}
        label={OUTLINE_LABEL}
        fold={{ open: !folded, onOpenChange: (open) => setFolded(!open) }}
        onJump={outline.jump}
      />
    </aside>
  );
}
