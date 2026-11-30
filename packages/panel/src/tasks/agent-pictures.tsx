import type { ComputerApps } from "@repo/features/agent-parts";
import {
  calledPicturesOf,
  recordedVideosOf,
  type ShownPicture,
  shownPicturesOf,
} from "@repo/features/agent-pictures-model";
import {
  type AgentAttachment,
  type AgentTranscriptMessage,
  agentAttachmentTypeOf,
} from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { isPlayedType, type KeptPicture } from "@repo/features/conversation-picture-wire";
import { type MessageFileChip, messageFileChips } from "@repo/features/message-files";
import { formatBytes } from "@repo/features/number-format";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_ICON_SIZE,
  AppIcon,
  type AppIconSize,
  type AppIconStandIn,
  isAudioDataUrl,
  isVideoDataUrl,
  PICTURE_SET_SHOWN,
  PictureSet,
  PictureSetTile,
} from "@repo/ui";
import {
  PICTURE_STATE,
  type PictureState,
  pictureStateOf,
  usePicture,
} from "@repo/ui/picture-read";
import { useQueries } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { askAct } from "../act.js";
import { pictureUnread } from "../failure-report.js";
import { PictureBlock } from "../picture-block.js";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { useAddToDescription } from "./add-to-description.js";
import { AttachedFileChips } from "./attached-file-chips.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { useWordFiles, WordFilesContext } from "./file-chips.js";

/**
 * agent-pictures.tsx -- the pictures in an agent's transcript: a set it showed with `show_media`, the pictures an integration's call answered, under the call's row, and an image a line handed it, over the line.
 *
 * Each picture is read once through the window's pictures
 * (`../picture-query.ts`), under the agent, or under the worker whose
 * transcript names it, and drawn as a description's picture is
 * (`../picture-block.tsx`): its own block while one, a quiet box while its
 * bytes are read, its words where it is gone. Several, whether the agent
 * showed them or an integration's call answered them under the call's row,
 * open or closed, are one set of tiles (`@repo/ui`'s `PictureSet`): a few
 * the agent showed in one row at their own shapes, more, and a call's
 * however few, as thumbnails that wrap, six drawn and
 * the rest read all the same for the viewer; a picture the call answered
 * that was not kept says so, with its size, since the model saw it all the
 * same, and a gone tile opens nothing. A press on any other opens the window's file viewer
 * walking the set, or the call's pictures, from it, with Add to description
 * beside Download where the transcript is drawn on a plan's page. A WebM
 * the agent recorded, shown as a picture or answered by its browser's
 * `stop_recording`, plays where it stands instead, its own block above the
 * call's pictures, with the player's own controls, Full screen among them
 * (`@repo/ui`'s `VideoPlayer`); its Expand opens the same viewer over the
 * call's videos and pictures, which plays it there. A sound clip the agent
 * showed plays where it stands the same way, as its waveform
 * (`@repo/ui`'s `AudioPlayer`). An image a line handed
 * the agent, which its row names by the picture it was kept as rather than
 * carrying its bytes, is read the same way and drawn among the line's files
 * (`SentMessage`).
 */

/** Where an agent's or a worker's pictures are read through: the scope the window keeps them under, and the read. */
export interface AgentPictureDoor {
  readonly owner: string;
  readonly read: PictureReader;
}

const AgentPicturesContext = createContext<AgentPictureDoor | undefined>(undefined);

/** Hands the transcript under it the door its pictures are read through. */
export const AgentPicturesProvider = AgentPicturesContext.Provider;

const NO_COMPUTER_APPS: ComputerApps = {
  byCall: new Map(),
  bySpelling: new Map(),
  byMachine: new Map(),
};

const ComputerAppsContext = createContext(NO_COMPUTER_APPS);

/** Hands what stands under it the apps the conversation's `computer` calls used, each named once (`computerAppsOf`): a call's row wears its app's icon by it, and a mention of an app is named and drawn by it where the window lists none of its own. */
export const ComputerAppsProvider = ComputerAppsContext.Provider;

/** The apps the conversation's `computer` calls used, each named once; none outside a conversation. */
export function useComputerApps(): ComputerApps {
  return useContext(ComputerAppsContext);
}

/** The icon a `computer` call's row wears: its own, or the newest a call on its app kept; none where no call on its app kept one. */
export function useComputerIcon(callId: string, own: string | undefined): string | undefined {
  const lent = useContext(ComputerAppsContext).byCall.get(callId)?.icon;

  return own ?? lent;
}

/**
 * The door to an agent's pictures, or a worker's where `callId` names the
 * delegation that started it; the cache keeps a worker's under its call, as
 * the service reads them from its own transcript.
 */
export function useAgentPictureDoor(agentId: string, callId?: string): AgentPictureDoor {
  const read = useCallback(
    (_owner: string, pictureId: string) =>
      askAct(ACT_KIND.AGENTS_PICTURE, {
        agentId,
        pictureId,
        ...(callId === undefined ? undefined : { callId }),
      }),
    [agentId, callId],
  );

  return useMemo(() => ({ owner: callId ?? agentId, read }), [agentId, callId, read]);
}

/** What the viewer saves a picture as: its words, or its file's name, under its type's extension. */
function viewerName(words: string, picture: KeptPicture): string {
  const extension = picture.mediaType.slice(picture.mediaType.indexOf("/") + 1);

  return `${words.replaceAll(/[/\\:]/gu, "-")}.${extension}`;
}

/** A held picture as the viewer takes it, beside the id it is opened by. */
interface HeldFile {
  readonly file: FileChip;
  readonly id: string;
}

/**
 * Where each picture `ids` names stands, read through `door` and watched, so
 * what draws them is drawn again as each read lands; one no id names, or
 * any with no door, is read by nothing and stands as reading.
 */
function usePictureStates(
  door: AgentPictureDoor | undefined,
  ids: readonly (string | undefined)[],
): readonly PictureState[] {
  return useQueries({
    queries: ids.map((id) =>
      pictureQuery(
        door?.owner ?? "",
        id ?? "",
        door === undefined || id === undefined ? undefined : door.read,
      ),
    ),
    combine: (results) => results.map((result) => pictureStateOf(result.data)),
  });
}

/** The pictures among `items` that landed, each standing as `states` says at its place, as the viewer takes files, each beside the place it stands at. */
function heldFiles(
  items: readonly ViewedPicture[],
  states: readonly PictureState[],
): readonly HeldFile[] {
  return items.flatMap(({ picture, words }, index) => {
    const state = states[index];

    if (state?.kind !== PICTURE_STATE.READY) return [];
    const file = { name: viewerName(words, picture), mediaType: picture.mediaType, url: state.url };

    return [{ file, id: picture.id }];
  });
}

/** A picture a viewer walks: what it was kept as, and its words. */
interface ViewedPicture {
  readonly picture: KeptPicture;
  readonly words: string;
}

/** The viewer a set or a call's chips open: how one is opened over its pictures, and the viewer while it stands. */
export interface PictureViewer {
  readonly open: (items: readonly ViewedPicture[], id: string) => void;
  readonly viewer: ReactNode;
}

/**
 * The viewer over a set's pictures, from the one named: each picture held
 * now among the files it walks, and each still read joining them as its
 * read lands, so a press on the first picture to land reaches the rest.
 */
function OpenViewer({
  door,
  items,
  id,
  onId,
  onClose,
  action,
}: {
  door: AgentPictureDoor;
  items: readonly ViewedPicture[];
  id: string;
  onId: (id: string) => void;
  onClose: () => void;
  action: ViewerAction | undefined;
}): ReactNode {
  const states = usePictureStates(
    door,
    items.map((each) => each.picture.id),
  );

  const files = heldFiles(items, states);
  const at = files.findIndex((each) => each.id === id);

  return at < 0 ? null : (
    <AttachmentViewer
      files={files.map((each) => each.file)}
      at={at}
      onAt={(next) => {
        const shown = files[next];

        if (shown !== undefined) onId(shown.id);
      }}
      onClose={onClose}
      action={action}
    />
  );
}

/** The viewer over a set's pictures, from the one named, until it is closed. */
function useViewer(door: AgentPictureDoor | undefined): PictureViewer {
  const addToDescription = useAddToDescription();

  const [viewing, setViewing] = useState<
    { readonly items: readonly ViewedPicture[]; readonly id: string } | undefined
  >();

  const open = useCallback(
    (items: readonly ViewedPicture[], id: string) => setViewing({ items, id }),
    [],
  );

  const viewer =
    viewing === undefined || door === undefined ? null : (
      <OpenViewer
        door={door}
        items={viewing.items}
        id={viewing.id}
        onId={(id) => setViewing({ ...viewing, id })}
        onClose={() => setViewing(undefined)}
        action={addToDescription}
      />
    );

  return { open, viewer };
}

/** One picture of a set the agent showed alone: its own block, at its own size up to the column's. */
function ShownOne({
  door,
  shown,
  onOpen,
}: {
  door: AgentPictureDoor;
  shown: ShownPicture & { readonly picture: KeptPicture };
  onOpen: () => void;
}): ReactNode {
  const state = usePicture(pictureQuery(door.owner, shown.picture.id, door.read), pictureUnread);

  // Note that a picture is described by its file's name, since its caption is drawn beside it, but a video's or a clip's player is named by the caption, because "Video: flow" says nothing of what it shows.
  const video =
    state.kind === PICTURE_STATE.READY && (isVideoDataUrl(state.url) || isAudioDataUrl(state.url));

  return (
    <PictureBlock
      state={state}
      alt={video && shown.caption !== "" ? shown.caption : shown.name}
      caption={shown.caption === "" ? undefined : shown.caption}
      onOpen={onOpen}
    />
  );
}

/** One tile of a set the agent showed, read through the door; one the call has not answered yet waits. */
function ShownTile({
  door,
  shown,
  onOpen,
}: {
  door: AgentPictureDoor;
  shown: ShownPicture;
  onOpen: (id: string) => void;
}): ReactNode {
  const words = shown.caption === "" ? shown.name : shown.caption;

  if (shown.picture === undefined) {
    return (
      <PictureSetTile
        state={{ kind: PICTURE_STATE.READING }}
        words={words}
        caption={shown.caption}
      />
    );
  }

  return (
    <KeptTile
      door={door}
      picture={shown.picture}
      words={words}
      caption={shown.caption}
      onOpen={onOpen}
    />
  );
}

/** A tile of a picture that was kept, read through the door, opening the viewer from it. */
function KeptTile({
  door,
  picture,
  words,
  caption,
  onOpen,
}: {
  door: AgentPictureDoor;
  picture: KeptPicture;
  words: string;
  caption: string;
  onOpen: (id: string) => void;
}): ReactNode {
  return (
    <PictureSetTile
      state={usePicture(pictureQuery(door.owner, picture.id, door.read), pictureUnread)}
      width={picture.width}
      height={picture.height}
      words={words}
      caption={caption}
      onOpen={() => onOpen(picture.id)}
    />
  );
}

/** A picture of a set past the six drawn, read all the same, so the viewer walks the whole set. */
function UnseenPicture({ door, picture }: { door: AgentPictureDoor; picture: KeptPicture }): null {
  usePicture(pictureQuery(door.owner, picture.id, door.read), pictureUnread);

  return null;
}

/** The pictures of a set past the six drawn, each read ahead for the viewer. */
function UnseenPictures({
  door,
  pictures,
}: {
  door: AgentPictureDoor;
  pictures: readonly (KeptPicture | undefined)[];
}): ReactNode {
  return pictures
    .slice(PICTURE_SET_SHOWN)
    .flatMap((picture) =>
      picture === undefined
        ? []
        : [<UnseenPicture key={picture.id} door={door} picture={picture} />],
    );
}

/**
 * A `show_media` or `show_image` call drawn as what it showed: one picture,
 * video, or sound clip as its own block, several pictures as one set, each
 * in its place while the call reads it.
 */
export function ShownPictures({
  input,
  output,
}: {
  input: Parameters<typeof shownPicturesOf>[0];
  output: Parameters<typeof shownPicturesOf>[1];
}): ReactNode {
  const door = useContext(AgentPicturesContext);
  const all = shownPicturesOf(input, output);

  if (door === undefined || all.length === 0) return null;

  return <ShownSet door={door} shown={all} />;
}

/**
 * Pictures and videos kept with their size, as a message of a thread draws
 * its files over its words, the Inbox's thread's alike (`inbox-message.tsx`):
 * thumbnails of one height (`PictureSet`'s `thumbnails`), a video as its
 * first frame under a play glyph, each opening one viewer over them all at
 * full size, its player for a video; a sound clip played where it stands,
 * having no picture to show. A Manager's, as its chat's row names them.
 */
export function KeptPictureRow({ shown }: { shown: readonly ShownPicture[] }): ReactNode {
  const door = useContext(AgentPicturesContext);

  if (door === undefined || shown.length === 0) return null;

  return <KeptRow door={door} shown={shown} />;
}

/** Whether a shown file was kept as a sound clip, which a set draws no tile of. */
function isShownSound(
  shown: ShownPicture,
): shown is ShownPicture & { readonly picture: KeptPicture } {
  return shown.picture?.mediaType.startsWith("audio/") === true;
}

/** The pictures, videos, and sound clips of `KeptPictureRow`, read through the door, one viewer over them all. */
function KeptRow({
  door,
  shown,
}: {
  door: AgentPictureDoor;
  shown: readonly ShownPicture[];
}): ReactNode {
  const { open, viewer } = useViewer(door);
  const sounds = shown.filter(isShownSound);
  const tiles = shown.filter((each) => !isShownSound(each));

  const kept = [...sounds, ...tiles].flatMap((each) =>
    each.picture === undefined
      ? []
      : [{ picture: each.picture, words: each.caption === "" ? each.name : each.caption }],
  );

  const openAt = (id: string) => open(kept, id);

  // Note that a picture's place among the message's is its identity: a message never reorders its files.
  return (
    <>
      {sounds.map((each, index) => (
        <ShownOne key={index} door={door} shown={each} onOpen={() => openAt(each.picture.id)} />
      ))}
      {tiles.length === 0 ? null : (
        <PictureSet label={SHOWN_LABEL} count={tiles.length} thumbnails>
          {tiles.slice(0, PICTURE_SET_SHOWN).map((each, index) => (
            <ShownTile key={index} door={door} shown={each} onOpen={openAt} />
          ))}
        </PictureSet>
      )}
      <UnseenPictures door={door} pictures={tiles.map((each) => each.picture)} />
      {viewer}
    </>
  );
}

/** Whether a shown file was kept as a video or a sound clip, played where it stands rather than drawn in a set. */
function isShownPlayed(
  shown: ShownPicture,
): shown is ShownPicture & { readonly picture: KeptPicture } {
  return shown.picture !== undefined && isPlayedType(shown.picture.mediaType);
}

/**
 * The pictures and videos of a `show_media` call, or a browser call's
 * recordings: each video played as its own block, then one picture as its
 * own block or several as one set, and one viewer over them all, which a
 * picture's press and a video's Expand open alike.
 */
function ShownSet({
  door,
  shown,
}: {
  door: AgentPictureDoor;
  shown: readonly ShownPicture[];
}): ReactNode {
  const { open, viewer } = useViewer(door);
  const videos = shown.filter(isShownPlayed);
  const stills = shown.filter((each) => !isShownPlayed(each));

  // Note that the viewer walks them in the order they are drawn, videos first, rather than the order the call named them.
  const kept = [...videos, ...stills].flatMap((each) =>
    each.picture === undefined
      ? []
      : [{ picture: each.picture, words: each.caption === "" ? each.name : each.caption }],
  );

  const openAt = (id: string) => open(kept, id);

  return (
    <>
      {videos.map((each, index) => (
        // Note that a video's place among the call's is its identity: a call never reorders.
        <ShownOne key={index} door={door} shown={each} onOpen={() => openAt(each.picture.id)} />
      ))}
      {stills.length === 0 ? null : <ShownStills door={door} shown={stills} openAt={openAt} />}
      {viewer}
    </>
  );
}

/** The pictures of a call that are no video: one as its own block, several as one set. */
function ShownStills({
  door,
  shown,
  openAt,
}: {
  door: AgentPictureDoor;
  shown: readonly ShownPicture[];
  openAt: (id: string) => void;
}): ReactNode {
  const [only] = shown;

  if (shown.length === 1 && only !== undefined && only.picture === undefined) {
    const caption = only.caption === "" ? undefined : only.caption;

    return (
      <PictureBlock state={{ kind: PICTURE_STATE.READING }} alt={only.name} caption={caption} />
    );
  }

  if (shown.length === 1 && only?.picture !== undefined) {
    const picture = only.picture;

    return <ShownOne door={door} shown={{ ...only, picture }} onOpen={() => openAt(picture.id)} />;
  }

  return (
    <div className="my-block-gap">
      <PictureSet label={SHOWN_LABEL} count={shown.length}>
        {shown.slice(0, PICTURE_SET_SHOWN).map((each, index) => (
          // Note that a picture's place in its set is its identity: a set never reorders.
          <ShownTile key={index} door={door} shown={each} onOpen={openAt} />
        ))}
      </PictureSet>
      <UnseenPictures door={door} pictures={shown.map((each) => each.picture)} />
    </div>
  );
}

/**
 * Where a call's pictures stand: under its row, open or closed, as an
 * integration's and a browser call's do; or in its body under its answer,
 * seen once the row is opened, as a computer call's window is, since the
 * agent reads a window at nearly every step and shows the developer what
 * matters itself.
 */
export const CALL_PICTURES_PLACE = { UNDER_ROW: "under-row", IN_BODY: "in-body" } as const;

export type CallPicturesPlace = (typeof CALL_PICTURES_PLACE)[keyof typeof CALL_PICTURES_PLACE];

/** What a set the agent showed is named, and what the pictures under a call's row are. */
const SHOWN_LABEL = "Pictures the agent showed";
const CALLED_LABEL = "Pictures the call answered";

/** Why a picture the call answered is not drawn: it was not kept, though the model saw it. */
function notKeptWords(byteCount: number): string {
  return `not kept · ${formatBytes(byteCount)}`;
}

/**
 * The pictures an integration's call answered, as a row of chips under its
 * line, open or closed: one kept is its thumbnail, opening the viewer over
 * the call's pictures; one not kept says so, with its size, since the
 * model saw it all the same. The videos a browser call recorded stand
 * under them as a `show_media` call's would.
 */
/** An app's icon a call kept beside the transcript, read through the transcript's door, in a call row's glyph seat; its stand-in (`AppIcon`'s) stands there until it lands, and for good where no icon was kept. */
export function KeptAppIcon({
  id,
  size = APP_ICON_SIZE.LINE,
  standIn,
}: {
  id: string | undefined;
  size?: AppIconSize | undefined;
  standIn?: AppIconStandIn | undefined;
}): ReactNode {
  const state = useKeptPicture(id);

  return (
    <AppIcon
      src={state.kind === PICTURE_STATE.READY ? state.url : undefined}
      size={size}
      standIn={standIn}
    />
  );
}

/** A picture a call kept, read through the transcript's door: its state while it is read, and its bytes once they land; none is read for no id. */
export function useKeptPicture(id: string | undefined): PictureState {
  const door = useContext(AgentPicturesContext);
  const read = id === undefined ? undefined : door?.read;

  return usePicture(pictureQuery(door?.owner ?? "", id ?? "", read), pictureUnread);
}

/** Several pictures calls kept, read through the transcript's door, each standing as it is read: an app's icons, say; none is read for no id. */
export function useKeptPictures(ids: readonly (string | undefined)[]): readonly PictureState[] {
  return usePictureStates(useContext(AgentPicturesContext), ids);
}

/** The viewer over pictures the calls kept, opened from one of them, and the viewer while it stands; nothing opens outside the transcript's door. */
export function useKeptPictureViewer(): PictureViewer {
  return useViewer(useContext(AgentPicturesContext));
}

export function CallPictures({
  tool,
  input,
  output,
  runnerKept,
  place = CALL_PICTURES_PLACE.UNDER_ROW,
}: {
  tool: string;
  input: Parameters<typeof calledPicturesOf>[1];
  output: Parameters<typeof calledPicturesOf>[2];
  /** The pictures the call's runner kept beside the transcript, the part's `pictures`. */
  runnerKept?: readonly KeptPicture[] | undefined;
  place?: CallPicturesPlace | undefined;
}): ReactNode {
  const door = useContext(AgentPicturesContext);
  const { open, viewer } = useViewer(door);
  const called = calledPicturesOf(tool, input, output, runnerKept);
  const recorded = recordedVideosOf(tool, output);

  if (door === undefined || (called.length === 0 && recorded.length === 0)) return null;
  const videos = recorded.length === 0 ? null : <ShownSet door={door} shown={recorded} />;

  if (called.length === 0) return <>{videos}</>;

  const kept = called.flatMap((each) =>
    each.kept ? [{ picture: each.picture, words: each.name }] : [],
  );

  const openAt = (id: string) => open(kept, id);

  // Note that a call's set draws every picture it answered, never six and a count, because one not kept says why only on its own tile and the viewer walks none of those.
  return (
    <>
      <div
        className={
          place === CALL_PICTURES_PLACE.IN_BODY
            ? undefined
            : "mt-list-gap mr-0 mb-item-gap ml-transcript-gutter"
        }
      >
        <PictureSet label={CALLED_LABEL} count={called.length} thumbnails>
          {called.map((each, index) =>
            each.kept ? (
              <KeptTile
                // Note that a picture's place among its call's is its identity: an answer never reorders.
                key={index}
                door={door}
                picture={each.picture}
                words={each.name}
                caption=""
                onOpen={openAt}
              />
            ) : (
              <PictureSetTile
                // Note that a picture's place among its call's is its identity: an answer never reorders.
                key={index}
                state={{ kind: PICTURE_STATE.MISSING }}
                words={each.name}
                why={notKeptWords(each.byteCount)}
              />
            ),
          )}
        </PictureSet>
        {viewer}
      </div>
      {videos}
    </>
  );
}

/** A file's bytes as a message carries them, read off a `data:` address; none for any other address. */
function attachmentOfData(name: string, url: string): AgentAttachment | undefined {
  const read = /^data:([^;,]+);base64,(.+)$/u.exec(url);
  const mediaType = read?.[1];
  const data = read?.[2];

  if (mediaType === undefined || data === undefined) return undefined;

  return { name, mediaType: agentAttachmentTypeOf(mediaType), data };
}

/** One of a line's files as Edit carries it again, by its place on the line, which never changes. */
export interface LineAttachment {
  readonly key: string;
  readonly attachment: AgentAttachment;
}

type UseLineAttachmentsResult = {
  readonly attachments: readonly LineAttachment[];
  readonly reading: boolean;
};

/**
 * A line's files as a message to the agent carries them again, for Edit to
 * send: each one the line holds inline, and each one kept as a picture whose
 * bytes the window has read, by its place on the line; and whether a
 * picture is still being read, which joins them once it lands. One that
 * is gone is left out.
 */
export function useLineAttachments(message: AgentTranscriptMessage): UseLineAttachmentsResult {
  const door = useContext(AgentPicturesContext);
  const files = messageFileChips(message);

  const states = usePictureStates(
    door,
    files.map(({ pictureId }) => pictureId),
  );

  let reading = false;

  const attachments = files.flatMap(({ name, url, pictureId }, index): LineAttachment[] => {
    const state = pictureId === undefined || door === undefined ? undefined : states[index];

    if (
      state !== undefined &&
      state.kind !== PICTURE_STATE.READY &&
      state.kind !== PICTURE_STATE.MISSING
    ) {
      reading = true;
    }

    const attachment = attachmentOfData(
      name,
      state?.kind === PICTURE_STATE.READY ? state.url : url,
    );

    return attachment === undefined ? [] : [{ key: String(index), attachment }];
  });

  return { attachments, reading };
}

/** A line's files as chips, each one kept as a picture read through the agent's pictures, its bytes once they land. */
function useKeptChips(files: readonly MessageFileChip[]): FileChip[] {
  const door = useContext(AgentPicturesContext);

  const states = usePictureStates(
    door,
    files.map(({ pictureId }) => pictureId),
  );

  return files.map(({ pictureId, ...chip }, index): FileChip => {
    const state = states[index];

    return pictureId !== undefined && state?.kind === PICTURE_STATE.READY
      ? { ...chip, url: state.url }
      : chip;
  });
}

/**
 * The files a line names in its words, each kept as a picture read through
 * the agent's pictures, handed to the words and the files' row under it as
 * `SentMessage` hands a sent line's: a queued message's too, whose
 * files the queue names by the id their bytes are read by.
 */
export function WordFilesOf({
  files,
  words,
  sending = false,
  moved,
  children,
}: {
  files: readonly MessageFileChip[];
  words: string;
  /** Whether the line is still on its way, its files going up with it. */
  sending?: boolean;
  /** The picture's name each marker the words were sent with names it by now, where they were marked anew (`markedPictures`). */
  moved?: ReadonlyMap<string, string> | undefined;
  children: ReactNode;
}): ReactNode {
  const shown = useWordFiles(useKeptChips(files), words, sending, moved);

  if (shown.named === undefined) return children;

  return (
    <WordFilesContext value={shown.named}>
      {children}
      {shown.viewer}
    </WordFilesContext>
  );
}

/**
 * Files as a line draws them, each one that names a picture rather than
 * carrying its bytes read through the agent's pictures, its thumbnail drawn
 * once they land: a sent line's (`SentMessage`), and a queued
 * message's, whose files the queue names by the id their bytes are read by.
 */
export function KeptFileChips({
  files,
  sending = false,
}: {
  files: readonly MessageFileChip[];
  /** Whether the line is still on its way, its row not yet read back. */
  sending?: boolean;
}): ReactNode {
  // Note that a file the words draw in place is not drawn over them again, and that a
  // marker draws the first file of its name alone, so a later file of that name stays here.
  const drawn = new Set(useContext(WordFilesContext)?.names);
  const chips = useKeptChips(files.filter((file) => !drawn.delete(file.name)));
  const addToDescription = useAddToDescription();

  return <AttachedFileChips files={chips} uploading={sending} action={addToDescription} />;
}
