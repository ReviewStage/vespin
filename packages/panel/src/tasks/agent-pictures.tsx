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
import { type FileChip, pictureFileName } from "@repo/features/attachment-model";
import { isPlayedType, type KeptPicture } from "@repo/features/conversation-picture-wire";
import type { CommentHolder } from "@repo/features/link-grammar";
import { type MessageFileChip, messageFileChips } from "@repo/features/message-files";
import { formatBytes } from "@repo/features/number-format";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_ICON_SIZE,
  AppIcon,
  type AppIconSize,
  type AppIconStandIn,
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
import { isAudioDataUrl, isVideoDataUrl } from "../media-data-url.js";
import { knownPictureSize, PICTURE_FIT, PictureBlock } from "../picture-block.js";
import { type PictureReader, pictureQuery } from "../picture-query.js";
import { recordingComparisonOf } from "../recording-comparison.js";
import { useAddToDescription } from "./add-to-description.js";
import { AttachedFileChips, mediaIdsOf } from "./attached-file-chips.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { useWordFiles, WordFilesContext } from "./file-chips.js";
import { useMediaCommentCounts } from "./media-comment-counts.js";
import { PictureCommentHolderProvider, PictureShownByProvider } from "./media-comments-context.js";
import { useOpenOnPictureAsk } from "./page-section-ask.js";
import { useOpenInThread } from "./thread-gallery.js";

export interface AgentPictureDoor {
  readonly owner: string;
  readonly read: PictureReader;
  readonly holder?: CommentHolder;
  readonly shownBy: string;
}

const AgentPicturesContext = createContext<AgentPictureDoor | undefined>(undefined);

export function AgentPicturesProvider({
  value,
  children,
}: {
  value: AgentPictureDoor;
  children?: ReactNode;
}): ReactNode {
  return (
    <AgentPicturesContext value={value}>
      <PictureShownByProvider value={value.shownBy}>
        <PictureCommentHolderProvider value={value.holder}>{children}</PictureCommentHolderProvider>
      </PictureShownByProvider>
    </AgentPicturesContext>
  );
}

const NO_COMPUTER_APPS: ComputerApps = {
  byCall: new Map(),
  bySpelling: new Map(),
  byMachine: new Map(),
};

const ComputerAppsContext = createContext(NO_COMPUTER_APPS);

export const ComputerAppsProvider = ComputerAppsContext.Provider;

export function useComputerApps(): ComputerApps {
  return useContext(ComputerAppsContext);
}

export function useComputerIcon(callId: string, own: string | undefined): string | undefined {
  const lent = useContext(ComputerAppsContext).byCall.get(callId)?.icon;

  return own ?? lent;
}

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

  return useMemo(
    () =>
      callId === undefined
        ? { owner: agentId, read, holder: { agentId }, shownBy: agentId }
        : { owner: callId, read, shownBy: agentId },
    [agentId, callId, read],
  );
}

export function useMessagePictureDoor(
  agentId: string,
  itemId: string | undefined,
): AgentPictureDoor {
  const agentDoor = useAgentPictureDoor(agentId);

  const readThread = useCallback(
    (owner: string, attachmentId: string) =>
      askAct(ACT_KIND.AGENTS_INBOX_ATTACHMENT, { itemId: owner, attachmentId }),
    [],
  );

  return useMemo(
    () =>
      itemId === undefined ? agentDoor : { owner: itemId, read: readThread, shownBy: agentId },
    [agentDoor, agentId, itemId, readThread],
  );
}

interface HeldFile {
  readonly file: FileChip;
  readonly id: string;
}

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

function heldFiles(
  items: readonly ViewedPicture[],
  states: readonly PictureState[],
  beforeStates: readonly PictureState[],
): readonly HeldFile[] {
  return items.flatMap(({ picture, words }, index) => {
    const state = states[index];

    if (state?.kind !== PICTURE_STATE.READY) return [];
    const beforeState = beforeStates[index];

    const comparison = recordingComparisonOf(
      picture.comparison,
      beforeState?.kind === PICTURE_STATE.READY ? beforeState.url : undefined,
    );

    const file: FileChip = {
      name: pictureFileName(words, picture.mediaType),
      mediaType: picture.mediaType,
      url: state.url,
      mediaId: picture.id,
      ...(picture.marks === undefined ? undefined : { marks: picture.marks }),
      ...(comparison === undefined ? undefined : { comparison }),
    };

    return [{ file, id: picture.id }];
  });
}

interface ViewedPicture {
  readonly picture: KeptPicture;
  readonly words: string;
}

export interface PictureViewer {
  readonly open: (items: readonly ViewedPicture[], id: string, withComments?: boolean) => void;
  readonly viewer: ReactNode;
}

function OpenViewer({
  door,
  items,
  id,
  withComments,
  onId,
  onClose,
  action,
}: {
  door: AgentPictureDoor;
  items: readonly ViewedPicture[];
  id: string;
  withComments: boolean;
  onId: (id: string) => void;
  onClose: () => void;
  action: ViewerAction | undefined;
}): ReactNode {
  const states = usePictureStates(
    door,
    items.map((each) => each.picture.id),
  );

  const beforeStates = usePictureStates(
    door,
    items.map((each) => each.picture.comparison?.beforeId),
  );

  const files = heldFiles(items, states, beforeStates);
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
      withComments={withComments}
      reviews
    />
  );
}

function useViewer(door: AgentPictureDoor | undefined): PictureViewer {
  const addToDescription = useAddToDescription();

  const [viewing, setViewing] = useState<
    | {
        readonly items: readonly ViewedPicture[];
        readonly id: string;
        readonly withComments: boolean;
      }
    | undefined
  >();

  const openInThread = useOpenInThread();

  const open = useCallback(
    (items: readonly ViewedPicture[], id: string, withComments = false) => {
      if (!openInThread(id, withComments)) setViewing({ items, id, withComments });
    },
    [openInThread],
  );

  const viewer =
    viewing === undefined || door === undefined ? null : (
      <OpenViewer
        door={door}
        items={viewing.items}
        id={viewing.id}
        withComments={viewing.withComments}
        onId={(id) => setViewing({ ...viewing, id })}
        onClose={() => setViewing(undefined)}
        action={addToDescription}
      />
    );

  return { open, viewer };
}

function ShownOne({
  door,
  shown,
  onOpen,
}: {
  door: AgentPictureDoor;
  shown: ShownPicture & { readonly picture: KeptPicture };
  onOpen: (withComments: boolean) => void;
}): ReactNode {
  const state = usePicture(pictureQuery(door.owner, shown.picture.id, door.read), pictureUnread);
  const [comments] = useMediaCommentCounts([shown.picture.id]);
  const wireComparison = shown.picture.comparison;

  const beforeState = usePicture(
    {
      ...pictureQuery(door.owner, wireComparison?.beforeId ?? "", door.read),
      enabled: wireComparison !== undefined,
    },
    pictureUnread,
  );

  const video =
    state.kind === PICTURE_STATE.READY && (isVideoDataUrl(state.url) || isAudioDataUrl(state.url));

  const comparison = recordingComparisonOf(
    wireComparison,
    beforeState.kind === PICTURE_STATE.READY ? beforeState.url : undefined,
  );

  return (
    <PictureBlock
      state={state}
      alt={video && shown.caption !== "" ? shown.caption : shown.name}
      caption={shown.caption === "" ? undefined : shown.caption}
      size={
        isPlayedType(shown.picture.mediaType)
          ? undefined
          : knownPictureSize(shown.picture.width, shown.picture.height)
      }
      marks={shown.picture.marks}
      comparison={comparison}
      onOpen={() => onOpen(false)}
      onOpenComments={() => onOpen(true)}
      fit={PICTURE_FIT.CHAT}
      openComments={comments?.open}
      unreadComments={comments?.unread}
    />
  );
}

function ShownTile({
  door,
  shown,
  onOpen,
}: {
  door: AgentPictureDoor;
  shown: ShownPicture;
  onOpen: (id: string, withComments?: boolean) => void;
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
  onOpen: (id: string, withComments?: boolean) => void;
}): ReactNode {
  const [comments] = useMediaCommentCounts([picture.id]);

  return (
    <PictureSetTile
      state={usePicture(pictureQuery(door.owner, picture.id, door.read), pictureUnread)}
      openComments={comments?.open}
      unreadComments={comments?.unread}
      width={picture.width}
      height={picture.height}
      words={words}
      caption={caption}
      onOpen={() => onOpen(picture.id, false)}
      onOpenComments={() => onOpen(picture.id, true)}
    />
  );
}

function UnseenPicture({ door, picture }: { door: AgentPictureDoor; picture: KeptPicture }): null {
  usePicture(pictureQuery(door.owner, picture.id, door.read), pictureUnread);

  return null;
}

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

interface ChatPictureDoor {
  readonly door: AgentPictureDoor;
  readonly byKey: ReadonlyMap<string, ShownPicture & { readonly picture: KeptPicture }>;
  readonly open: (key: string, withComments: boolean) => void;
}

const ChatPicturesContext = createContext<ChatPictureDoor | undefined>(undefined);

export function ChatPictures({
  shown,
  children,
}: {
  shown: readonly (ShownPicture & { readonly key: string })[];
  children: ReactNode;
}): ReactNode {
  const door = useContext(AgentPicturesContext);
  const { open, viewer } = useViewer(door);

  const chat = useMemo(() => {
    if (door === undefined) return undefined;

    const kept = shown.flatMap((each) =>
      each.picture === undefined ? [] : [{ ...each, picture: each.picture }],
    );

    const items = kept.map((each) => ({
      picture: each.picture,
      words: each.caption === "" ? each.name : each.caption,
    }));

    return {
      door,
      byKey: new Map(kept.map((each) => [each.key, each] as const)),
      open: (key: string, withComments: boolean) => {
        const id = kept.find((each) => each.key === key)?.picture.id;

        if (id !== undefined) open(items, id, withComments);
      },
    };
  }, [door, shown, open]);

  useOpenOnPictureAsk(chatIds(chat), (id) => {
    const key = [...(chat?.byKey ?? [])].find(([, each]) => each.picture.id === id)?.[0];

    if (key !== undefined) chat?.open(key, true);
  });

  return (
    <ChatPicturesContext value={chat}>
      {children}
      {viewer}
    </ChatPicturesContext>
  );
}

export function useChatPictureDrawer(): ((address: string) => ReactNode | undefined) | undefined {
  const chat = useContext(ChatPicturesContext);

  return useMemo(() => {
    if (chat === undefined) return undefined;

    return (address: string) => {
      const shown = chat.byKey.get(address);

      return shown === undefined ? undefined : (
        <ShownOne
          door={chat.door}
          shown={shown}
          onOpen={(withComments) => chat.open(address, withComments)}
        />
      );
    };
  }, [chat]);
}

export function KeptPictureRow({ shown }: { shown: readonly ShownPicture[] }): ReactNode {
  const door = useContext(AgentPicturesContext);

  if (door === undefined || shown.length === 0) return null;

  return <KeptRow door={door} shown={shown} />;
}

function KeptRow({
  door,
  shown,
}: {
  door: AgentPictureDoor;
  shown: readonly ShownPicture[];
}): ReactNode {
  const { open, viewer } = useViewer(door);
  const played = shown.filter(isShownPlayed);
  const tiles = shown.filter((each) => !isShownPlayed(each));

  const kept = [...played, ...tiles].flatMap((each) =>
    each.picture === undefined
      ? []
      : [{ picture: each.picture, words: each.caption === "" ? each.name : each.caption }],
  );

  const openAt = (id: string, withComments = false) => open(kept, id, withComments);
  useOpenOnPictureAsk(keptIds(kept), (id) => openAt(id, true));

  return (
    <>
      {played.map((each, index) => (
        <ShownOne
          key={index}
          door={door}
          shown={each}
          onOpen={(withComments) => openAt(each.picture.id, withComments)}
        />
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

function keptIds(kept: readonly ViewedPicture[]): readonly string[] {
  return kept.map((each) => each.picture.id);
}

function chatIds(chat: ChatPictureDoor | undefined): readonly string[] {
  return chat === undefined ? [] : [...chat.byKey.values()].map((each) => each.picture.id);
}

function isShownPlayed(
  shown: ShownPicture,
): shown is ShownPicture & { readonly picture: KeptPicture } {
  return shown.picture !== undefined && isPlayedType(shown.picture.mediaType);
}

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

  const kept = [...videos, ...stills].flatMap((each) =>
    each.picture === undefined
      ? []
      : [{ picture: each.picture, words: each.caption === "" ? each.name : each.caption }],
  );

  const openAt = (id: string, withComments = false) => open(kept, id, withComments);
  useOpenOnPictureAsk(keptIds(kept), (id) => openAt(id, true));

  return (
    <>
      {videos.map((each, index) => (
        <ShownOne
          key={index}
          door={door}
          shown={each}
          onOpen={(withComments) => openAt(each.picture.id, withComments)}
        />
      ))}
      {stills.length === 0 ? null : <ShownStills door={door} shown={stills} openAt={openAt} />}
      {viewer}
    </>
  );
}

function ShownStills({
  door,
  shown,
  openAt,
}: {
  door: AgentPictureDoor;
  shown: readonly ShownPicture[];
  openAt: (id: string, withComments?: boolean) => void;
}): ReactNode {
  const [only] = shown;

  if (shown.length === 1 && only !== undefined && only.picture === undefined) {
    const caption = only.caption === "" ? undefined : only.caption;

    return (
      <PictureBlock
        state={{ kind: PICTURE_STATE.READING }}
        alt={only.name}
        caption={caption}
        fit={PICTURE_FIT.CHAT}
      />
    );
  }

  if (shown.length === 1 && only?.picture !== undefined) {
    const picture = only.picture;

    return (
      <ShownOne
        door={door}
        shown={{ ...only, picture }}
        onOpen={(withComments) => openAt(picture.id, withComments)}
      />
    );
  }

  return (
    <div className="my-block-gap">
      <PictureSet label={SHOWN_LABEL} count={shown.length}>
        {shown.slice(0, PICTURE_SET_SHOWN).map((each, index) => (
          <ShownTile key={index} door={door} shown={each} onOpen={openAt} />
        ))}
      </PictureSet>
      <UnseenPictures door={door} pictures={shown.map((each) => each.picture)} />
    </div>
  );
}

export const CALL_PICTURES_PLACE = { UNDER_ROW: "under-row", IN_BODY: "in-body" } as const;

export type CallPicturesPlace = (typeof CALL_PICTURES_PLACE)[keyof typeof CALL_PICTURES_PLACE];

const SHOWN_LABEL = "Pictures the agent showed";
const CALLED_LABEL = "Pictures the call answered";

function notKeptWords(byteCount: number): string {
  return `not kept · ${formatBytes(byteCount)}`;
}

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

export function useKeptPicture(id: string | undefined): PictureState {
  const door = useContext(AgentPicturesContext);
  const read = id === undefined ? undefined : door?.read;

  return usePicture(pictureQuery(door?.owner ?? "", id ?? "", read), pictureUnread);
}

export function useKeptPictures(ids: readonly (string | undefined)[]): readonly PictureState[] {
  return usePictureStates(useContext(AgentPicturesContext), ids);
}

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

  const openAt = (id: string, withComments = false) => open(kept, id, withComments);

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
                key={index}
                door={door}
                picture={each.picture}
                words={each.name}
                caption=""
                onOpen={openAt}
              />
            ) : (
              <PictureSetTile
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

function attachmentOfData(name: string, url: string): AgentAttachment | undefined {
  const comma = url.indexOf(",");
  const mediaType = /^data:([^;,]+);base64,$/u.exec(url.slice(0, comma + 1))?.[1];
  const data = url.slice(comma + 1);

  if (mediaType === undefined || data === "") return undefined;

  return { name, mediaType: agentAttachmentTypeOf(mediaType), data };
}

export interface LineAttachment {
  readonly key: string;
  readonly attachment: AgentAttachment;
}

type UseLineAttachmentsResult = {
  readonly attachments: readonly LineAttachment[];
  readonly reading: boolean;
};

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

function playsInLine(chip: FileChip): boolean {
  return isVideoDataUrl(chip.url) || isAudioDataUrl(chip.url);
}

function useKeptChips(files: readonly MessageFileChip[]): FileChip[] {
  const door = useContext(AgentPicturesContext);

  const states = usePictureStates(
    door,
    files.map(({ pictureId }) => pictureId),
  );

  const beforeStates = usePictureStates(
    door,
    files.map(({ wireComparison }) => wireComparison?.beforeId),
  );

  return files.map(({ pictureId, wireComparison, ...chip }, index): FileChip => {
    const state = states[index];
    const beforeState = beforeStates[index];

    const comparison =
      recordingComparisonOf(
        wireComparison,
        beforeState?.kind === PICTURE_STATE.READY ? beforeState.url : undefined,
      ) ?? chip.comparison;

    const url =
      pictureId !== undefined && state?.kind === PICTURE_STATE.READY ? state.url : chip.url;

    return {
      ...chip,
      url,
      ...(pictureId === undefined || chip.mediaId !== undefined
        ? undefined
        : { mediaId: pictureId }),
      ...(comparison === undefined ? undefined : { comparison }),
    };
  });
}

export function WordFilesOf({
  files,
  words,
  sending = false,
  children,
}: {
  files: readonly MessageFileChip[];
  words: string;
  sending?: boolean;
  children: ReactNode;
}): ReactNode {
  const shown = useWordFiles(useKeptChips(files), words, sending, useAddToDescription());

  if (shown.named === undefined) return children;

  return (
    <WordFilesContext value={shown.named}>
      {children}
      {shown.viewer}
    </WordFilesContext>
  );
}

export function KeptFileChips({
  files,
  sending = false,
}: {
  files: readonly MessageFileChip[];
  sending?: boolean;
}): ReactNode {
  const drawn = new Set(useContext(WordFilesContext)?.names);
  const chips = useKeptChips(files.filter((file) => !drawn.delete(file.name)));
  const addToDescription = useAddToDescription();
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  const [commentsAsked, setCommentsAsked] = useState(false);
  const played = chips.filter(playsInLine);
  const rest = chips.filter((chip) => !playsInLine(chip));
  const playedComments = useMediaCommentCounts(played.map((chip) => chip.mediaId));

  const openInThread = useOpenInThread();

  const open = (index: number, withComments: boolean) => {
    const chip = played[index];

    if (openInThread(chip?.mediaId ?? chip?.url, withComments)) return;
    setCommentsAsked(withComments);
    setViewing(index);
  };

  useOpenOnPictureAsk(mediaIdsOf(played), (mediaId) =>
    open(
      played.findIndex((chip) => chip.mediaId === mediaId),
      true,
    ),
  );

  return (
    <>
      {played.map((chip, index) => (
        <PictureBlock
          key={index}
          state={{ kind: PICTURE_STATE.READY, url: chip.url }}
          alt={chip.name}
          caption={undefined}
          marks={chip.marks}
          comparison={chip.comparison}
          onOpen={() => open(index, false)}
          onOpenComments={() => open(index, true)}
          openComments={playedComments[index]?.open}
          unreadComments={playedComments[index]?.unread}
        />
      ))}
      {viewing === undefined ? null : (
        <AttachmentViewer
          files={played}
          at={viewing}
          onAt={setViewing}
          onClose={() => setViewing(undefined)}
          action={addToDescription}
          withComments={commentsAsked}
          reviews
        />
      )}
      <AttachedFileChips files={rest} uploading={sending} action={addToDescription} />
    </>
  );
}
