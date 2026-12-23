import { inlineAttachmentsOf } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  PAGE_FIND_ACT,
  PAGE_FIND_KEY,
  PAGE_FIND_TYPE,
  type PageFindAsk,
  pageFindAnswerSchema,
} from "@repo/features/page-find";
import { pageLinkPressSchema } from "@repo/features/page-link";
import {
  type FrameBox,
  PAGE_PICK_ACT,
  PAGE_PICK_TYPE,
  type PageMark,
  type PagePickAsk,
  type PagePicked,
  pagePickAnswerSchema,
} from "@repo/features/page-pick";
import {
  PAGE_FILE_EXTENSION,
  type PageLine,
  type PagePlace,
  pageFileStem,
} from "@repo/features/page-wire";
import {
  PAGE_ZOOM_ACTUAL,
  PAGE_ZOOM_KEY,
  type PageZoomKey,
  pageZoomMoves,
  pageZoomWords,
} from "@repo/features/page-zoom";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { standalonePageDocument } from "@repo/features/standalone-page-document";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { CodeLines, TasksPageSourceAnswer } from "@repo/features/tasks-view";
import { countWords, loadingWords, TERM } from "@repo/features/words";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  Button,
  CornerCount,
  cn,
  cssCustomProperties,
  DownloadIcon,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  IconButton,
  type OutlineMarks,
  PaneBar,
  PaneBarActions,
  PlaceholderScope,
  RESIZE_EDGE_SIDE,
  ResizeEdge,
  Skeleton,
  SkeletonRegion,
  STATUS_TONE,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  Tooltip,
  useResizeEdge,
} from "@repo/ui";
import {
  commentsHome,
  type DescriptionCommentsControl,
  openThread,
} from "@repo/ui/description-comments";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeXmlIcon,
  GLYPH,
  MessageSquarePlusIcon,
  MessageSquareTextIcon,
  MinusIcon,
  PlusIcon,
  RotateCwIcon,
} from "@repo/ui/icons";
import { pageTab, tabKey } from "@repo/ui/tab-strip-model";
import { type UseQueryResult, useQuery, useQueryClient } from "@tanstack/react-query";
import { Equal, Option, Schema } from "effect";
import {
  Activity,
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import {
  type DescriptionCommentPlace,
  type Draft,
  type DraftPageElement,
  useDraftWriter,
  useKeptDraft,
} from "../composer-drafts.js";
import { useCopyToast } from "../copy-feedback.js";
import { useLinkItems, useLinkWorkspace } from "../copy-link-item.js";
import { barMenu, type MenuAction } from "../desktop/action-menu.js";
import {
  PAGE_COMMENTS_WIDTH,
  usePageCommentsWidth,
  usePagePinsHidden,
} from "../desktop/folded-groups.js";
import {
  PAGE_COMMENT_LAYER,
  PAGE_COMMENTS,
  PENDING_PAGE_COMMENT,
} from "../desktop/pages-on-demand.js";
import { useTabActions } from "../desktop/strip-tabs.js";
import { unreadShown } from "../failure-report.js";
import {
  type FindChord,
  FindScope,
  type FindSource,
  type FindTally,
  useFindPress,
  useFindSource,
} from "../find-in-tab.js";
import { openPageInBrowserItem } from "../open-in-browser-item.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { usePhoneRoom } from "../stage-room.js";
import { useToast } from "../toast.js";
import {
  COMMENTS_FILTER,
  type CommentsFilter,
  holdsFiles,
  ownWordsIn,
  PAGE_COMMENT_WORDS,
  type PageCommentOn,
  pageDraftPlace,
  threadsByElement,
  unreadComments,
  unreadLabel,
  withQuote,
} from "./comment-focus.js";
import { COMMENTS_COLUMN, useCommentsColumn } from "./comments-column.js";
import type { PageComments } from "./description-comments.js";
import { useSaveText } from "./file-menu.js";
import { FramePictures } from "./frame-pictures.js";
import { useFrameKeys } from "./page-keys.js";
import { PageOutline, usePageOutline } from "./page-outline.js";
import {
  CommentReviewPress,
  PAGE_REVIEW_LEAD,
  type PageReviewControl,
  usePageReview,
} from "./page-review.js";
import { PAGE_SANDBOX } from "./page-sandbox.js";
import {
  type PageCommentAsk,
  type PageVersionAsk,
  settlePageComment,
  settlePageVersion,
  usePageCommentAsk,
  usePageVersionAsk,
} from "./page-section-ask.js";
import { PAGE_ROOM, usePageTheme } from "./page-theme.js";
import { usePageZoom } from "./page-zoom.js";
import { pageSourceQueryOptions, pageSourcesKey } from "./repository-reads.js";
import { opensAsLink, useOpenLink } from "./use-open-link.js";
import { useViewSettingsSheet, VIEW_SETTINGS_SCOPE, ViewSettingsButton } from "./view-settings.js";
import { WholeFile, type WholeFileNote, WholeFileSkeleton } from "./whole-file.js";

const PAGE_SURFACES = [SURFACE_KIND.PAGE] as const;

const PAGE_VIEW = {
  PAGE: "page",
  SOURCE: "source",
} as const;

type PageView = (typeof PAGE_VIEW)[keyof typeof PAGE_VIEW];

const SOURCE_READ = {
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
} as const;

type SourceRead =
  | { readonly kind: typeof SOURCE_READ.READING }
  | { readonly kind: typeof SOURCE_READ.READY; readonly lines: CodeLines }
  | { readonly kind: typeof SOURCE_READ.FAILED };

const SOURCE_READING: SourceRead = { kind: SOURCE_READ.READING };

const CHORD_OF_KEY = {
  [PAGE_FIND_KEY.FIND]: APP_COMMAND.FIND,
  [PAGE_FIND_KEY.NEXT]: APP_COMMAND.FIND_NEXT,
  [PAGE_FIND_KEY.PREVIOUS]: APP_COMMAND.FIND_PREVIOUS,
} as const satisfies Record<(typeof PAGE_FIND_KEY)[keyof typeof PAGE_FIND_KEY], FindChord>;

const readFindAnswer = Schema.decodeUnknownOption(pageFindAnswerSchema);

const readLinkPress = Schema.decodeUnknownOption(pageLinkPressSchema);

const readPick = Schema.decodeUnknownOption(pagePickAnswerSchema);

function sourceText(lines: CodeLines): string {
  return lines.map((line) => line.map((run) => run.text).join("")).join("\n");
}

function useFrameFind(frame: RefObject<HTMLIFrameElement | null>) {
  const press = useFindPress();

  const [find] = useState(() => {
    const listeners = new Set<(tally: FindTally) => void>();
    const held = { query: "", selection: "" };
    const post = (ask: PageFindAsk) => frame.current?.contentWindow?.postMessage(ask, "*");

    const search = (query: string) => {
      held.query = query;
      post({ type: PAGE_FIND_TYPE, act: PAGE_FIND_ACT.SEARCH, query });
    };

    const source: FindSource = {
      search,
      step: (query, by) => {
        held.query = query;
        post({ type: PAGE_FIND_TYPE, act: PAGE_FIND_ACT.STEP, query, by });
      },
      clear: () => {
        held.query = "";
        post({ type: PAGE_FIND_TYPE, act: PAGE_FIND_ACT.CLEAR });
      },
      onTally: (listener) => {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
      selection: () =>
        held.selection.length === 0 || held.selection.includes("\n") ? undefined : held.selection,
    };

    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const answer = readFindAnswer(event.data);

      if (Option.isNone(answer)) return;

      if ("key" in answer.value) {
        press(CHORD_OF_KEY[answer.value.key]);
      } else if ("selection" in answer.value) {
        held.selection = answer.value.selection;
      } else if (held.query.length > 0) {
        const { count, at } = answer.value.tally;

        for (const listener of listeners) listener({ count, at: at < count ? at : -1 });
      }
    };

    const loaded = () => {
      held.selection = "";

      if (held.query.length > 0) search(held.query);
    };

    return { source, hear, loaded };
  });

  useEffect(() => {
    window.addEventListener("message", find.hear);

    return () => window.removeEventListener("message", find.hear);
  }, [find]);
  useFindSource(find.source);

  return find.loaded;
}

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

interface FrameComments {
  readonly picking: boolean;
  readonly shown: string | undefined;
  readonly covered: number;
  readonly hinted: readonly string[] | undefined;
  readonly marks: readonly PageMark[];
  readonly onPicked: (picked: PagePicked) => void;
  readonly onStopped: () => void;
  readonly onPressed: () => void;
}

interface FrameSaid {
  readonly marks: ReadonlyMap<string, FrameBox | null>;
  readonly places: ReadonlyMap<string, number>;
  readonly selected: PagePicked | undefined;
  readonly over: string | undefined;
}

const NOTHING_SAID: FrameSaid = {
  marks: new Map(),
  places: new Map(),
  selected: undefined,
  over: undefined,
};

function sameMarks(a: readonly PageMark[], b: readonly PageMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((mark, at) => mark.path === b[at]?.path && mark.words === b[at]?.words)
  );
}

function samePaths(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((path, at) => path === b[at]);
}

function useFrameComments(frame: RefObject<HTMLIFrameElement | null>, asks: FrameComments) {
  const latest = useRef(asks);
  latest.current = asks;
  const [said, setSaid] = useState<FrameSaid>(NOTHING_SAID);

  const post = useCallback(
    (ask: PagePickAsk) => frame.current?.contentWindow?.postMessage(ask, "*"),
    [frame],
  );

  const told = useRef<{
    picking: boolean;
    shown: string | undefined;
    covered: number;
    hinted: readonly string[] | undefined;
    marks: readonly PageMark[];
  }>({ picking: false, shown: undefined, covered: 0, hinted: undefined, marks: [] });

  const { picking, shown, hinted, marks } = asks;
  const covered = shown === undefined ? 0 : asks.covered;
  useEffect(() => {
    if (picking !== told.current.picking) {
      post({ type: PAGE_PICK_TYPE, act: picking ? PAGE_PICK_ACT.START : PAGE_PICK_ACT.STOP });
    }

    if (shown !== told.current.shown || covered !== told.current.covered) {
      post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.SHOW, path: shown ?? "", covered });
    }

    if (!samePaths(hinted ?? [], told.current.hinted ?? [])) {
      post({
        type: PAGE_PICK_TYPE,
        act: PAGE_PICK_ACT.HINT,
        path: hinted?.[0] ?? "",
        paths: hinted ?? [],
      });
    }

    if (!sameMarks(marks, told.current.marks)) {
      post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.MARK, marks });
    }

    told.current = { picking, shown, covered, hinted, marks };
  }, [post, picking, shown, covered, hinted, marks]);

  const loaded = useCallback(() => {
    const { picking, shown, covered, marks } = latest.current;
    setSaid(NOTHING_SAID);

    if (picking) post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.START });

    if (shown !== undefined) {
      post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.SHOW, path: shown, covered });
    }

    if (marks.length > 0) post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.MARK, marks });
  }, [post]);

  const show = useCallback(
    (path: string) => post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.SHOW, path }),
    [post],
  );

  const unselect = useCallback(() => {
    setSaid((was) => ({ ...was, selected: undefined }));
    post({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.UNSELECT });
  }, [post]);

  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;
      const answer = readPick(event.data);

      if (Option.isNone(answer)) return;
      const message = answer.value;

      if ("marks" in message) {
        const marks = new Map(message.marks.map(({ path, box }) => [path, box]));

        const places = new Map(
          message.marks.flatMap(({ path, at }) => (at === undefined ? [] : [[path, at] as const])),
        );

        return setSaid((was) => ({ ...was, marks, places }));
      }

      if ("selected" in message) {
        const selected = message.selected ?? undefined;

        return setSaid((was) => ({ ...was, selected }));
      }

      if ("over" in message) {
        const over = message.over ?? undefined;

        return setSaid((was) => ({ ...was, over }));
      }

      if ("pressed" in message) return latest.current.onPressed();

      if ("opened" in message) return;

      if (!latest.current.picking) return;

      if ("stopped" in message) return latest.current.onStopped();

      if (navigator.userActivation?.isActive !== true) return;
      latest.current.onPicked(message.picked);
    };

    window.addEventListener("message", hear);

    return () => window.removeEventListener("message", hear);
  }, [frame]);

  return { said, loaded, show, unselect };
}

function useFrameFocus(frame: RefObject<HTMLIFrameElement | null>): void {
  useEffect(() => {
    const blurred = () => {
      const element = frame.current;

      if (element !== null && document.activeElement === element) {
        element.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      }
    };

    window.addEventListener("blur", blurred);

    return () => window.removeEventListener("blur", blurred);
  }, [frame]);
}

const PAGE_SKELETON = { TITLE: "42%", LINES: ["96%", "90%", "64%", "0%", "92%", "78%"] } as const;

function PageSkeleton(): React.JSX.Element {
  return (
    <div className="page-skeleton">
      <SkeletonRegion label={loadingWords("the page")} delay>
        <Text variant={TEXT_VARIANT.TITLE} as={TEXT_ELEMENT.DIV}>
          <Skeleton width={PAGE_SKELETON.TITLE} />
        </Text>
        {PAGE_SKELETON.LINES.map((width, at) => (
          <Text key={at} as={TEXT_ELEMENT.DIV}>
            <Skeleton width={width} />
          </Text>
        ))}
      </SkeletonRegion>
    </div>
  );
}

function PageFrame({
  title,
  src,
  frame,
  room,
  outlined,
  zoom,
  onLoaded,
  children,
}: {
  title: string;
  src: string;
  frame: RefObject<HTMLIFrameElement | null>;
  room: RefObject<HTMLDivElement | null>;
  outlined: boolean;
  zoom: number;
  onLoaded?: (() => void) | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  const [framedSrc, setFramedSrc] = useState<string>();
  const found = useFrameFind(frame);
  useFrameKeys(frame);
  useFrameLinks(frame);
  usePageTheme(frame, PAGE_ROOM.OWN, { outlined, zoom });
  useFrameFocus(frame);
  const loaded = framedSrc === src;

  return (
    <div ref={room} className="page-view-room relative flex min-h-0 flex-1">
      <iframe
        ref={frame}
        className={cn("block min-h-0 w-full flex-1 border-0", !loaded && "invisible")}
        title={title}
        src={src}
        sandbox={PAGE_SANDBOX}
        allow=""
        referrerPolicy="no-referrer"
        onLoad={() => {
          setFramedSrc(src);
          found();
          onLoaded?.();
        }}
      />
      {loaded ? null : <PageSkeleton />}
      <FramePictures key={src} frame={frame} />
      {children}
    </div>
  );
}

function sourceRead(source: UseQueryResult<TasksPageSourceAnswer>): SourceRead {
  if (source.isPending || (source.isFetching && !source.isSuccess)) return SOURCE_READING;

  if (source.isError || !("lines" in source.data)) return { kind: SOURCE_READ.FAILED };

  return { kind: SOURCE_READ.READY, lines: source.data.lines };
}

const PAGE_SOURCE_NAME = "page.html";

const SOURCE_UNREAD = "Couldn't load the page's source.";

const NO_NOTES: readonly WholeFileNote[] = [];

function PageSource({
  title,
  version,
  read,
  onRetry,
}: {
  title: string;
  version: string;
  read: SourceRead;
  onRetry: () => void;
}): React.JSX.Element {
  const text = useMemo(
    () => (read.kind === SOURCE_READ.READY ? sourceText(read.lines) : ""),
    [read],
  );

  if (read.kind === SOURCE_READ.READING) {
    return <WholeFileSkeleton label={loadingWords("the source")} />;
  }

  if (read.kind === SOURCE_READ.FAILED) {
    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.PAGE_READ)}
        onRetry={onRetry}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        {SOURCE_UNREAD}
      </ErrorState>
    );
  }

  return (
    <Fill
      as={FILL_ELEMENT.SECTION}
      className="page-view-room file-tab bg-card-code"
      aria-label={`${title} source`}
    >
      <WholeFile
        name={PAGE_SOURCE_NAME}
        text={text}
        revision={version}
        lit={undefined}
        notes={NO_NOTES}
        findFrom={1}
      />
    </Fill>
  );
}

function useSourceActions(place: PagePlace, page: PageLine, version: number): MenuAction[] {
  const queryClient = useQueryClient();
  const copyWithToast = useCopyToast();
  const saveText = useSaveText();
  const show = useToast();

  const withSource = (use: (text: string) => void) =>
    queryClient.fetchQuery(pageSourceQueryOptions(place, page.id, version)).then(
      ({ lines }) => use(sourceText(lines)),
      (cause: unknown) =>
        show({
          words: SOURCE_UNREAD,
          tone: STATUS_TONE.DANGER,
          failure: { surface: FAILURE_SURFACE.PAGE_READ, cause },
        }),
    );

  return [
    {
      label: "Copy source",
      icon: <GLYPH.COPY />,
      onSelect: () => void withSource((text) => copyWithToast(text, "Source copied")),
    },
    {
      label: "Download HTML",
      icon: <DownloadIcon />,
      onSelect: () =>
        void withSource((text) =>
          saveText(
            `${pageFileStem(page.title)}${PAGE_FILE_EXTENSION}`,
            standalonePageDocument(page.title, text),
          ),
        ),
    },
  ];
}

const VERSION_ROW = "Version";

function versionActions(
  version: number,
  latest: number,
  onStep: (version: number) => void,
): MenuAction[] {
  if (latest <= 1) return [];

  return [
    {
      label: "Earlier version",
      row: VERSION_ROW,
      icon: <ChevronLeftIcon aria-hidden="true" />,
      disabled: version <= 1,
      stays: true,
      onSelect: () => onStep(Math.max(version - 1, 1)),
    },
    {
      label: "Latest version",
      row: VERSION_ROW,
      detail: `${version}/${latest}`,
      disabled: version >= latest,
      stays: true,
      onSelect: () => onStep(latest),
    },
    {
      label: "Later version",
      row: VERSION_ROW,
      icon: <ChevronRightIcon aria-hidden="true" />,
      disabled: version >= latest,
      stays: true,
      onSelect: () => onStep(Math.min(version + 1, latest)),
    },
  ];
}

const ZOOM_ROW = "Zoom";

function zoomActions(zoom: number, press: (key: PageZoomKey) => void): MenuAction[] {
  return [
    {
      label: "Zoom out",
      row: ZOOM_ROW,
      icon: <MinusIcon aria-hidden="true" />,
      disabled: !pageZoomMoves(zoom, PAGE_ZOOM_KEY.OUT),
      stays: true,
      onSelect: () => press(PAGE_ZOOM_KEY.OUT),
    },
    {
      label: "Actual size",
      row: ZOOM_ROW,
      detail: pageZoomWords(zoom),
      disabled: !pageZoomMoves(zoom, PAGE_ZOOM_KEY.ACTUAL),
      stays: true,
      onSelect: () => press(PAGE_ZOOM_KEY.ACTUAL),
    },
    {
      label: "Zoom in",
      row: ZOOM_ROW,
      icon: <PlusIcon aria-hidden="true" />,
      disabled: !pageZoomMoves(zoom, PAGE_ZOOM_KEY.IN),
      stays: true,
      onSelect: () => press(PAGE_ZOOM_KEY.IN),
    },
  ];
}

function useCommenting(place: DescriptionCommentPlace | undefined) {
  const drafts = useDraftWriter();
  const kept = useKeptDraft(place);
  const [column, changeColumn] = useCommentsColumn(COMMENTS_COLUMN.PAGE);
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState<PageCommentOn | undefined>(undefined);
  const [open, setOpen] = useState<readonly string[] | undefined>(undefined);

  const begin = (on: PageCommentOn, quote: string | undefined) => {
    setPicking(false);
    setOpen(undefined);
    const quoted = pending !== undefined || on.element?.words === true;

    if (place !== undefined && quote !== undefined && quoted) {
      drafts.update(place, (was) => ({ ...was, text: withQuote(was.text, quote) }));
    }

    if (pending === undefined) setPending(on);
  };

  const element = pending?.element;
  useEffect(() => {
    if (place === undefined || pending === undefined || !holdsAny(kept)) return;

    if (Equal.equals(kept.element, element)) return;
    drafts.update(place, (was) => withElement(was, element));
  }, [place, pending, kept, element, drafts]);

  const dismiss = () => {
    setPicking(false);
    setOpen(undefined);

    if (pending === undefined) return;
    setPending(undefined);

    if (place === undefined) return;
    drafts.update(place, (was) =>
      ownWordsIn(was.text) || was.attachments.length > 0 ? was : { ...was, text: "" },
    );
  };

  return {
    column,
    picking,
    pending,
    open,
    toggleColumn: () => changeColumn((was) => !was),
    startPick: () => {
      setOpen(undefined);
      setPicking(true);
    },
    stopPick: () => setPicking(false),
    quote: ({ box, crop, ...element }: PagePicked) =>
      begin({ element, box, ...(crop === undefined ? undefined : { crop }) }, element.quote),
    wholePage: () => begin({ element: undefined, box: undefined }, undefined),
    started: (threadId: string) => {
      setPending(undefined);
      setOpen([threadId]);
    },
    dismiss,
    setOpen,
    drafted:
      pending === undefined && (ownWordsIn(kept.text) || kept.attachments.length > 0)
        ? {
            words: kept.text,
            attachments: inlineAttachmentsOf(kept.attachments),
            element: kept.element,
          }
        : undefined,
    reopen: (box: FrameBox | undefined) => {
      setPicking(false);
      setOpen(undefined);
      setPending({ element: kept.element, box });
    },
  };
}

function holdsAny(draft: Draft): boolean {
  return draft.text !== "" || draft.attachments.length > 0;
}

function withElement(draft: Draft, element: DraftPageElement | undefined): Draft {
  const { element: _was, ...rest } = draft;

  return element === undefined ? rest : { ...rest, element };
}

const PIN_KEYS = [APP_COMMAND.TOGGLE_COMMENT_PINS] as const;

const PAGE_PINS_WORDS = {
  HIDE: "Hide comment pins",
  SHOW: "Show comment pins",
} as const;

const COMMENTS_SHARE = 0.5;

function pageReserve(row: HTMLElement): number {
  return row.getBoundingClientRect().width * (1 - COMMENTS_SHARE);
}

function threadMarks(
  threads: readonly DescriptionCommentThread[],
  held: PageReviewControl["held"],
  drafted: DraftPageElement | undefined,
): readonly PageMark[] {
  const quoted = new Map<string, Set<string>>();

  const mark = (path: string, words: string | undefined) => {
    const marked = quoted.get(path) ?? new Set<string>();
    quoted.set(path, marked);

    if (words !== undefined) marked.add(words);
  };

  for (const [path, onIt] of threadsByElement(threads)) {
    for (const thread of onIt) {
      mark(path, thread.scope === DESCRIPTION_COMMENT_SCOPE.WORDS ? thread.quote : undefined);
    }
  }

  for (const { element } of held) {
    if (element !== undefined)
      mark(element.path, element.words === true ? element.quote : undefined);
  }

  if (drafted !== undefined) mark(drafted.path, undefined);

  return [...quoted].flatMap(([path, words]) =>
    words.size === 0 ? [{ path }] : [...words].map((each) => ({ path, words: each })),
  );
}

export function PagePane(props: ComponentProps<typeof PagePaneBody>): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={PAGE_SURFACES}>
      <PagePaneBody {...props} />
    </PlaceholderScope>
  );
}

function PagePaneBody({
  place,
  page,
  findActive,
  bar,
  comments,
  dock,
}: {
  place: PagePlace;
  page: PageLine;
  findActive: boolean;
  dock?: ReactNode;
  bar?:
    | { readonly room: HTMLElement | null; readonly shown: boolean; readonly menu: boolean }
    | undefined;
  comments?:
    | {
        readonly control: DescriptionCommentsControl;
        readonly doors: Parameters<typeof PageComments>[0]["doors"];
      }
    | undefined;
}): React.JSX.Element {
  const [reloads, setReloads] = useState(0);
  const [view, setView] = useState<PageView>(PAGE_VIEW.PAGE);

  const commentHome = comments === undefined ? undefined : commentsHome(comments.control);

  const commenting = useCommenting(
    commentHome === undefined ? undefined : pageDraftPlace(commentHome, page.id),
  );

  const frame = useRef<HTMLIFrameElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const pageZoom = usePageZoom(frame);
  const threads = comments?.control.threads;
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const versionAsk = usePageVersionAsk(page.id);
  const [heardVersion, setHeardVersion] = useState<PageVersionAsk | undefined>(undefined);

  if (versionAsk !== undefined && heardVersion !== versionAsk) {
    setHeardVersion(versionAsk);
    setChosen(versionAsk.version >= page.version ? undefined : versionAsk.version);
  }

  useEffect(() => {
    if (heardVersion !== undefined) settlePageVersion(heardVersion);
  }, [heardVersion]);

  const version = chosen === undefined ? page.version : Math.min(chosen, page.version);
  const phone = usePhoneRoom();
  const review = usePageReview(comments?.control, page.id, version);
  const reviewing = phone ? undefined : review;
  const draftedOn = commenting.drafted?.element;
  const pins = usePagePinsHidden();

  const marks = useMemo(
    () =>
      pins.hidden
        ? threadMarks([], [], draftedOn)
        : threadMarks(threads ?? [], reviewing?.held ?? [], draftedOn),
    [pins.hidden, threads, reviewing?.held, draftedOn],
  );

  const [commentsFilter, setCommentsFilter] = useState<CommentsFilter>(COMMENTS_FILTER.OPEN);
  const [hinted, setHinted] = useState<readonly string[] | undefined>(undefined);
  const [showing, setShowing] = useState<string | undefined>(undefined);

  const shown =
    threads?.find((thread) => commenting.open?.includes(thread.id) === true)?.page?.element ??
    showing;

  const startingCard = useRef<HTMLDivElement>(null);
  const [covered, setCovered] = useState(0);

  const framed = useFrameComments(frame, {
    picking: commenting.picking,
    shown,
    covered,
    hinted,
    marks,
    onPicked: commenting.quote,
    onStopped: commenting.stopPick,
    onPressed: () => {
      setShowing(undefined);

      if (!holdsFiles(startingCard)) commenting.dismiss();
    },
  });

  const commentAsk = usePageCommentAsk(page.id);
  const askedThread = threads?.find((thread) => thread.id === commentAsk?.threadId);
  const [heardAsk, setHeardAsk] = useState<PageCommentAsk | undefined>(undefined);

  if (commentAsk !== undefined && askedThread !== undefined && heardAsk !== commentAsk) {
    setHeardAsk(commentAsk);
    setShowing(undefined);
    setCommentsFilter(openThread(askedThread) ? COMMENTS_FILTER.OPEN : COMMENTS_FILTER.RESOLVED);
    commenting.setOpen([askedThread.id]);
  }

  useEffect(() => {
    if (heardAsk !== undefined) settlePageComment(heardAsk);
  }, [heardAsk]);

  const linkedOpen =
    heardAsk !== undefined && commenting.open?.includes(heardAsk.threadId) === true;

  const columnShown = commenting.column || (pins.hidden && linkedOpen);

  const queryClient = useQueryClient();
  const step = (to: number) => setChosen(to === page.version ? undefined : to);
  const showingSource = view === PAGE_VIEW.SOURCE;

  const sourceQuery = useQuery({
    ...pageSourceQueryOptions(place, page.id, version),
    enabled: showingSource,
  });

  const toggleLabel = showingSource ? "View page" : "View source";
  const toggleView = () => setView(showingSource ? PAGE_VIEW.PAGE : PAGE_VIEW.SOURCE);
  const commentsLabel = columnShown ? "Hide comments" : "Show comments";

  const unreadThreads =
    comments === undefined ? 0 : unreadComments(comments.control.threads, comments.doors.me);

  const commentsWidth = usePageCommentsWidth();
  const outline = usePageOutline(frame, page.id, `${page.id}@${version}@${reloads}`);

  const openByElement = threadsByElement(threads ?? []);

  const outlineMarks: OutlineMarks | undefined =
    comments === undefined || openByElement.size === 0
      ? undefined
      : {
          items: [...openByElement].flatMap(([path, onIt]) => {
            const at = framed.said.places.get(path);

            return at === undefined ? [] : [{ key: path, at, count: onIt.length }];
          }),
          label: (count) => `Open ${countWords(count, TERM.COMMENT)}`,
          onOpen: (paths) => {
            if (reviewing?.editing === true) return;
            setShowing(undefined);
            commenting.setOpen(
              paths.flatMap((path) => openByElement.get(path)?.map((thread) => thread.id) ?? []),
            );

            if (paths[0] !== undefined) framed.show(paths[0]);
          },
        };

  const commentsEdge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width: commentsWidth.width,
    bounds: PAGE_COMMENTS_WIDTH,
    reserve: pageReserve,
    label: "Resize comments",
    onResize: commentsWidth.onResize,
    onToggleCollapsed: commenting.toggleColumn,
  });

  const comment = () => {
    if (commenting.picking) return commenting.stopPick();
    setView(PAGE_VIEW.PAGE);
    commenting.startPick();
  };

  const commentsAction: MenuAction[] =
    comments === undefined
      ? []
      : [
          {
            label: PAGE_COMMENT_WORDS.COMMENT,
            icon: <MessageSquarePlusIcon aria-hidden="true" />,
            onSelect: comment,
          },
          {
            label: commentsLabel,
            icon: <MessageSquareTextIcon aria-hidden="true" />,
            onSelect: commenting.toggleColumn,
          },
        ];

  const pinsSubject =
    comments === undefined
      ? undefined
      : shortcutSubject(SHORTCUT_SUBJECT.TAB, tabKey(pageTab(page.id)));

  const togglePins = () => {
    if (!pins.hidden) {
      setShowing(undefined);

      if (!commenting.column) commenting.setOpen(undefined);
    }

    pins.toggle();
  };

  useShortcutTarget(bar?.shown === false ? undefined : pinsSubject, PIN_KEYS);
  useAppCommand(
    APP_COMMAND.TOGGLE_COMMENT_PINS,
    comments === undefined || bar?.shown === false ? undefined : togglePins,
  );

  const pinsAction: MenuAction[] =
    pinsSubject === undefined
      ? []
      : [
          {
            label: pins.hidden ? PAGE_PINS_WORDS.SHOW : PAGE_PINS_WORDS.HIDE,
            icon: pins.hidden ? <GLYPH.SHOW /> : <GLYPH.HIDE />,
            command: APP_COMMAND.TOGGLE_COMMENT_PINS,
            subject: pinsSubject,
            onSelect: togglePins,
          },
        ];

  const reload = () => {
    setReloads((was) => was + 1);
    void queryClient.resetQueries({ queryKey: pageSourcesKey(place, page.id) });
  };

  const sourceActions = useSourceActions(place, page, version);

  const viewSourceAction: MenuAction = {
    label: toggleLabel,
    icon: <CodeXmlIcon aria-hidden="true" />,
    onSelect: toggleView,
  };

  const reloadAction: MenuAction = {
    label: "Reload page",
    icon: <RotateCwIcon aria-hidden="true" />,
    onSelect: reload,
  };

  const settings = useViewSettingsSheet({ kind: VIEW_SETTINGS_SCOPE.LINES });
  const workspace = useLinkWorkspace();

  const linkedPlace = { ...place, kind: LINK_DESTINATION.PAGE, pageId: page.id } as const;

  const copyLink = useLinkItems()(linkedPlace).slice(0, 1);

  const inBrowser = workspace === undefined ? [] : [openPageInBrowserItem(linkedPlace, workspace)];

  const linkActions = [...copyLink, ...inBrowser];

  const zoom = showingSource ? [] : zoomActions(pageZoom.zoom, pageZoom.zoomBy);

  const versionSteps = versionActions(version, page.version, step);

  useTabActions(
    phone
      ? [
          versionSteps,
          [...commentsAction, ...pinsAction, viewSourceAction, reloadAction],
          zoom,
          showingSource ? [settings.action, ...sourceActions] : sourceActions,
          linkActions,
        ].filter((group) => group.length > 0)
      : [
          versionSteps,
          bar?.menu === false ? linkActions : inBrowser,
          sourceActions,
          zoom,
          [...pinsAction, viewSourceAction, reloadAction],
        ].filter((group) => group.length > 0),
  );

  const barMenuGroups = [
    versionSteps,
    [...pinsAction, viewSourceAction, reloadAction],
    sourceActions,
    zoom,
    linkActions,
  ].filter((group) => group.length > 0);

  const paneMenu =
    bar?.menu === false || barMenuGroups.length === 0 ? undefined : barMenu("Page", barMenuGroups);

  const tools = (
    <>
      {showingSource || pageZoom.zoom === PAGE_ZOOM_ACTUAL ? null : (
        <Tooltip label="Actual size" fixedCopy>
          <Button
            variant={BUTTON_VARIANT.QUIET}
            onClick={() => pageZoom.zoomBy(PAGE_ZOOM_KEY.ACTUAL)}
          >
            {pageZoomWords(pageZoom.zoom)}
          </Button>
        </Tooltip>
      )}
      {showingSource ? <ViewSettingsButton scope={{ kind: VIEW_SETTINGS_SCOPE.LINES }} /> : null}
      {comments === undefined ? null : (
        <>
          <Tooltip label={PAGE_COMMENT_WORDS.COMMENT} fixedCopy>
            <IconButton
              icon={<MessageSquarePlusIcon aria-hidden="true" />}
              label={PAGE_COMMENT_WORDS.COMMENT}
              pressed={commenting.picking}
              onClick={comment}
            />
          </Tooltip>
          {review.held.length > 0 ? (
            <CommentReviewPress
              review={review}
              lead={PAGE_REVIEW_LEAD}
              pendingOf={(held, busy) => (
                <PENDING_PAGE_COMMENT
                  comment={held}
                  review={review}
                  busy={busy}
                  title={page.title}
                  onShow={(path) => {
                    setView(PAGE_VIEW.PAGE);
                    setShowing(path);
                  }}
                />
              )}
            />
          ) : null}
          <Tooltip label={unreadLabel(commentsLabel, unreadThreads)} fixedCopy>
            <IconButton
              icon={
                <CornerCount count={unreadThreads}>
                  <MessageSquareTextIcon aria-hidden="true" />
                </CornerCount>
              }
              label={unreadLabel(commentsLabel, unreadThreads)}
              aria-expanded={columnShown}
              onClick={commenting.toggleColumn}
            />
          </Tooltip>
        </>
      )}
    </>
  );

  return (
    <FindScope
      className="page-view-find"
      active={findActive}
      subject={{ place, tab: pageTab(page.id) }}
    >
      <Fill className="page-view file-view">
        {phone ? (
          settings.sheet
        ) : bar === undefined ? (
          <PaneBar
            title={"agentId" in place ? page.title : undefined}
            menu={paneMenu}
            actions={tools}
          />
        ) : bar.room === null ? null : (
          createPortal(
            <Activity mode={bar.shown ? "visible" : "hidden"}>
              <PaneBarActions actions={tools} menu={paneMenu} />
            </Activity>,
            bar.room,
          )
        )}
        <div className="page-view-row relative flex min-h-0 flex-1">
          {showingSource ? (
            <PageSource
              title={page.title}
              version={`${page.id}@${version}`}
              read={sourceRead(sourceQuery)}
              onRetry={() => void sourceQuery.refetch()}
            />
          ) : (
            <PageFrame
              key={reloads}
              title={page.title}
              src={appPlatform().pageFrameUrl({ ...place, pageId: page.id, version })}
              frame={frame}
              room={room}
              outlined={outline.hasOutline}
              zoom={pageZoom.zoom}
              onLoaded={() => {
                framed.loaded();
                outline.loaded();
              }}
            >
              {comments === undefined ? null : (
                <PAGE_COMMENT_LAYER
                  starting={startingCard}
                  control={comments.control}
                  doors={comments.doors}
                  page={{ id: page.id, version }}
                  room={room}
                  marks={framed.said.marks}
                  selected={framed.said.selected}
                  over={framed.said.over}
                  picking={commenting.picking}
                  pending={commenting.pending}
                  open={commenting.open}
                  floats={!columnShown}
                  pinsHidden={pins.hidden}
                  onOpen={commenting.setOpen}
                  onHint={setHinted}
                  onReply={(selected) => {
                    framed.unselect();
                    commenting.quote(selected);
                  }}
                  onWholePage={commenting.wholePage}
                  onStopPick={commenting.stopPick}
                  onStarted={commenting.started}
                  onCancel={commenting.dismiss}
                  drafted={commenting.drafted}
                  onReopen={commenting.reopen}
                  onCovered={setCovered}
                  review={reviewing}
                />
              )}
              <PageOutline outline={outline} marks={outlineMarks} />
            </PageFrame>
          )}
          {comments === undefined || !columnShown ? null : (
            <aside
              className="page-comments-column"
              aria-label="Comments"
              data-aside={commenting.picking ? "" : undefined}
              style={cssCustomProperties({ "--page-comments-width": `${commentsWidth.width}px` })}
            >
              <ResizeEdge edge={commentsEdge} />
              <PAGE_COMMENTS
                control={comments.control}
                doors={comments.doors}
                review={reviewing}
                open={commenting.open}
                filter={commentsFilter}
                onFilter={setCommentsFilter}
                onOpen={(thread) =>
                  commenting.setOpen(thread === undefined ? undefined : [thread.id])
                }
              />
            </aside>
          )}
        </div>
        {dock}
      </Fill>
    </FindScope>
  );
}
