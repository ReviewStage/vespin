import type { FileChip } from "@repo/features/attachment-model";
import { inboxAttachmentOf } from "@repo/features/inbox-attachment-link";
import type { InboxMessage } from "@repo/features/inbox-wire";
import type { RecordingComparisonWire, RecordingMark } from "@repo/features/recording-wire";
import { cssCustomProperties, joinRefs, PictureSetTile, useNearView } from "@repo/ui";
import { PICTURE_STATE, type PictureState, usePicture } from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  type RefCallback,
  type RefObject,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { pictureUnread } from "../failure-report.js";
import {
  knownPictureSize,
  PICTURE_BLOCK_CLASS,
  PICTURE_FIT,
  PictureBlock,
  type PictureSize,
} from "../picture-block.js";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { recordingComparisonOf } from "../recording-comparison.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { useMediaCommentCounts } from "./media-comment-counts.js";
import type { InboxImageReads } from "./use-task-inbox.js";

const UNNAMED_PICTURE = "Picture";

const UNSAVEABLE = /[/\\:]/gu;

interface DrawnPicture {
  readonly attachmentId: string;
  readonly alt: string;
  readonly caption: string | undefined;
  readonly name: string | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
  readonly anchor: RefObject<HTMLElement | null>;
}

interface InboxPicturesDoor {
  readonly itemId: string;
  readonly read: PictureReader;
  readonly register: (key: string, picture: DrawnPicture) => () => void;
  readonly open: (key: string, withComments?: boolean) => void;
}

const InboxPicturesContext = createContext<InboxPicturesDoor | undefined>(undefined);

type SizedFile = NonNullable<InboxMessage["files"]>[number];

export const InboxPictureFiles = createContext<readonly SizedFile[]>([]);

function viewerFile(picture: WalkedPicture, url: string, beforeUrl?: string | undefined): FileChip {
  const mediaType = url.slice("data:".length, url.indexOf(";"));
  const words = picture.caption || UNNAMED_PICTURE;
  const saved = picture.name ?? `${words}.${mediaType.slice(mediaType.indexOf("/") + 1)}`;
  const alt = picture.alt === "" ? undefined : picture.alt;

  const comparison = recordingComparisonOf(picture.comparison, beforeUrl);

  return {
    name: saved.replace(UNSAVEABLE, "-"),
    mediaType,
    url,
    mediaId: picture.attachmentId,
    alt,
    ...(picture.marks === undefined ? undefined : { marks: picture.marks }),
    ...(comparison === undefined ? undefined : { comparison }),
  };
}

export function InboxPicture({
  attachmentId,
  alt,
  caption,
  name,
}: {
  attachmentId: string;
  alt: string;
  caption: string | undefined;
  name?: string | undefined;
}): React.JSX.Element | null {
  const door = useContext(InboxPicturesContext);
  const file = useContext(InboxPictureFiles).find((each) => each.attachmentId === attachmentId);
  const size = knownPictureSize(file?.width, file?.height);
  const marks = file?.marks;
  const wireComparison = file?.comparison;
  const key = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const [place, { near, height }] = useNearView();
  const placed = useMemo(() => joinRefs(anchor, place), [place]);
  const register = door?.register;
  const [comments] = useMediaCommentCounts([near ? attachmentId : undefined]);

  const state = usePicture(
    { ...pictureQuery(door?.itemId ?? "", attachmentId, door?.read), enabled: near },
    pictureUnread,
  );

  const beforeState = usePicture(
    {
      ...pictureQuery(door?.itemId ?? "", wireComparison?.beforeId ?? "", door?.read),
      enabled: near && wireComparison !== undefined,
    },
    pictureUnread,
  );

  useLayoutEffect(
    () =>
      register?.(key, {
        attachmentId,
        alt,
        caption,
        name,
        marks,
        comparison: wireComparison,
        anchor,
      }),
    [register, key, attachmentId, alt, caption, name, marks, wireComparison],
  );

  if (door === undefined) return null;

  if (!near && height !== undefined) {
    return (
      <span
        ref={placed}
        className={`${PICTURE_BLOCK_CLASS} h-picture-held`}
        style={cssCustomProperties({ "--picture-held-height": `${height}px` })}
        data-state="away"
      />
    );
  }

  if (state.kind === PICTURE_STATE.READY && near) {
    const comparison = recordingComparisonOf(
      wireComparison,
      beforeState.kind === PICTURE_STATE.READY ? beforeState.url : undefined,
    );

    return (
      <PictureBlock
        ref={placed}
        state={state}
        alt={alt}
        caption={caption}
        size={size}
        marks={marks}
        comparison={comparison}
        onOpen={() => door.open(key)}
        onOpenComments={() => door.open(key, true)}
        openComments={comments?.open}
        unreadComments={comments?.unread}
        fit={PICTURE_FIT.CHAT}
      />
    );
  }

  return (
    <PictureBlock
      ref={placed}
      state={near ? state : { kind: PICTURE_STATE.READING }}
      alt={alt}
      caption={caption}
      size={size}
      fit={PICTURE_FIT.CHAT}
    />
  );
}

export function InboxPictureTile({
  attachmentId,
  name,
  size,
}: {
  attachmentId: string;
  name: string;
  size: PictureSize | undefined;
}): React.JSX.Element | null {
  const door = useContext(InboxPicturesContext);
  const key = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const [place, { near }] = useNearView();
  const placed = useMemo(() => joinRefs(anchor, place), [place]);
  const register = door?.register;
  const [comments] = useMediaCommentCounts([near ? attachmentId : undefined]);

  const state = usePicture(
    { ...pictureQuery(door?.itemId ?? "", attachmentId, door?.read), enabled: near },
    pictureUnread,
  );

  useLayoutEffect(
    () => register?.(key, { attachmentId, alt: name, caption: undefined, name, anchor }),
    [register, key, attachmentId, name],
  );

  if (door === undefined) return null;

  if (!near) {
    const away = state.kind === PICTURE_STATE.MISSING ? state : { kind: PICTURE_STATE.READING };

    return (
      <PictureSetTile
        state={away}
        width={size?.width}
        height={size?.height}
        words={name}
        tileRef={placed}
      />
    );
  }

  return (
    <PictureSetTile
      state={state}
      width={size?.width}
      height={size?.height}
      words={name}
      onOpen={() => door.open(key)}
      onOpenComments={() => door.open(key, true)}
      openComments={comments?.open}
      unreadComments={comments?.unread}
      tileRef={placed}
    />
  );
}

export interface InboxPictureThumb {
  readonly state: PictureState;
  readonly anchor: RefCallback<HTMLElement>;
  readonly open: () => void;
}

export function useInboxPictureThumb(
  attachmentId: string,
  alt: string,
  marks?: readonly RecordingMark[] | undefined,
): InboxPictureThumb | undefined {
  const door = useContext(InboxPicturesContext);
  const key = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const register = door?.register;

  const state = usePicture(
    { ...pictureQuery(door?.itemId ?? "", attachmentId, door?.read), enabled: door !== undefined },
    pictureUnread,
  );

  useLayoutEffect(
    () => register?.(key, { attachmentId, alt, caption: alt, name: undefined, marks, anchor }),
    [register, key, attachmentId, alt, marks],
  );

  const place = useCallback((element: HTMLElement | null) => {
    anchor.current = element;
  }, []);

  if (door === undefined) return undefined;

  return { state, anchor: place, open: () => door.open(key) };
}

interface ViewedPicture {
  readonly itemId: string;
  readonly key: string;
  readonly attachmentId: string;
  readonly withComments: boolean;
}

interface WalkedPicture {
  readonly key: string;
  readonly attachmentId: string;
  readonly alt: string;
  readonly caption: string | undefined;
  readonly name: string | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
  readonly comparison?: RecordingComparisonWire | undefined;
}

function inDrawnOrder(drawn: ReadonlyMap<string, DrawnPicture>): readonly WalkedPicture[] {
  const standing = [...drawn].flatMap(
    ([key, { attachmentId, alt, caption, name, marks, comparison, anchor }]) =>
      anchor.current === null
        ? []
        : [{ key, attachmentId, alt, caption, name, marks, comparison, element: anchor.current }],
  );

  standing.sort((one, other) =>
    one.element.compareDocumentPosition(other.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );

  return standing.map(({ key, attachmentId, alt, caption, name, marks, comparison }) => ({
    key,
    attachmentId,
    alt,
    caption,
    name,
    marks,
    comparison,
  }));
}

function stillDrawn(drawn: ReadonlyMap<string, DrawnPicture>, shown: ViewedPicture): boolean {
  if (drawn.has(shown.key)) return true;

  return [...drawn.values()].some((picture) => picture.attachmentId === shown.attachmentId);
}

function ItemViewer({
  itemId,
  pictures,
  shown,
  onShow,
  onClose,
}: {
  itemId: string;
  pictures: readonly WalkedPicture[];
  shown: ViewedPicture;
  onShow: (picture: WalkedPicture) => void;
  onClose: () => void;
}): React.JSX.Element | null {
  const reads = useQueries({
    queries: pictures.map((picture) => pictureQuery(itemId, picture.attachmentId)),
    combine: (results) => results.map((result) => result.data),
  });

  const beforeReads = useQueries({
    queries: pictures.map((picture) => ({
      ...pictureQuery(itemId, picture.comparison?.beforeId ?? ""),
      enabled: picture.comparison !== undefined,
    })),
    combine: (results) => results.map((result) => result.data),
  });

  const held = pictures.flatMap((picture, index) => {
    const read = reads[index];

    if (read?.kind !== PICTURE_STATE.READY) return [];
    const beforeRead = beforeReads[index];
    const beforeUrl = beforeRead?.kind === PICTURE_STATE.READY ? beforeRead.url : undefined;

    return [{ picture, file: viewerFile(picture, read.url, beforeUrl) }];
  });

  const byKey = held.findIndex((each) => each.picture.key === shown.key);

  const at =
    byKey >= 0 ? byKey : held.findIndex((each) => each.picture.attachmentId === shown.attachmentId);

  if (at < 0) return null;

  return (
    <AttachmentViewer
      files={held.map((each) => each.file)}
      at={at}
      onAt={(next) => {
        const walked = held[next];

        if (walked !== undefined) onShow(walked.picture);
      }}
      onClose={onClose}
      withComments={shown.withComments}
      reviews
    />
  );
}

export function InboxPictures({
  itemId,
  control,
  children,
}: {
  itemId: string;
  control: InboxImageReads;
  children: ReactNode;
}): React.JSX.Element {
  const { read } = control;
  const drawn = useRef(new Map<string, DrawnPicture>());
  const [viewing, setViewing] = useState<ViewedPicture | undefined>();

  const register = useCallback((key: string, picture: DrawnPicture) => {
    drawn.current.set(key, picture);
    setViewing((now) => (now === undefined ? now : { ...now }));

    return () => {
      drawn.current.delete(key);
      setViewing((now) => (now === undefined ? now : { ...now }));
    };
  }, []);

  useLayoutEffect(() => {
    if (viewing !== undefined && !stillDrawn(drawn.current, viewing)) setViewing(undefined);
  }, [viewing]);

  const open = useCallback(
    (key: string, withComments = false) => {
      const picture = drawn.current.get(key);

      if (picture !== undefined)
        setViewing({ itemId, key, attachmentId: picture.attachmentId, withComments });
    },
    [itemId],
  );

  const door = useMemo<InboxPicturesDoor>(
    () => ({ itemId, read, register, open }),
    [itemId, read, register, open],
  );

  return (
    <InboxPicturesContext value={door}>
      {children}
      {viewing?.itemId === itemId ? (
        <ItemViewer
          itemId={itemId}
          pictures={inDrawnOrder(drawn.current)}
          shown={viewing}
          onShow={({ key, attachmentId }) => setViewing({ ...viewing, key, attachmentId })}
          onClose={() => setViewing(undefined)}
        />
      ) : null}
    </InboxPicturesContext>
  );
}

export function useInboxPictureDrawer():
  | ((src: string, alt: string, caption: string | undefined) => ReactNode | undefined)
  | undefined {
  const door = useContext(InboxPicturesContext);

  return useMemo(() => {
    if (door === undefined) return undefined;

    return (src: string, alt: string, caption: string | undefined) => {
      const named = inboxAttachmentOf(src);

      if (named?.itemId !== door.itemId) return undefined;

      return <InboxPicture attachmentId={named.attachmentId} alt={alt} caption={caption} />;
    };
  }, [door]);
}
