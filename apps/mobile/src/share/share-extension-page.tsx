import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import {
  type ShareChat,
  type ShareThreads,
  shareChatsRead,
  withShareThread,
} from "@repo/features/ios-share-chats";
import {
  keptShare,
  SHARE_EXTENSION_WORDS,
  type SharedField,
  type SharedPicture,
  sharedField,
  sharedPicturesIn,
  shareKeptNote,
} from "@repo/features/ios-share-extension";
import { freshShareDestinations, type ShareReader } from "@repo/features/ios-share-live";
import {
  SHARE_PAGE_WORDS,
  type ShareOpenThread,
  type SharePicked,
} from "@repo/features/ios-share-page-model";
import { shareSendKeys, shareSendOf } from "@repo/features/ios-share-send";
import {
  managerSuggestionDonationOf,
  SHARE_DESTINATION_KIND,
  SHARE_DRAFT_PICTURE_FILES,
  type ShareDestination,
  type ShareDestinations,
  type ShareSnapshotRead,
  shareDraftJson,
  shareSnapshotRead,
  suggestedSharePick,
} from "@repo/features/ios-share-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import {
  BUZZ,
  buzz,
  type ComposerPills,
  CopyWordsProvider,
  type PillFieldHandle,
  ReadLinkStandingsProvider,
} from "@repo/ui-native/share-sheet";
import { Effect } from "effect";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { shareExtensionModule } from "./share-extension-module.js";
import {
  chatFromExtension,
  destinationsFromExtension,
  extensionToken,
  linkStandingFromExtension,
  reactFromExtension,
  sendFromExtension,
  threadFromExtension,
} from "./share-extension-send.js";
import { SharePage, type SharePageBarProps } from "./share-page.js";

const PAGE_PHASE = {
  READING: "reading",
  READY: "ready",
  SENDING: "sending",
  KEPT: "kept",
} as const;

type PagePhase = (typeof PAGE_PHASE)[keyof typeof PAGE_PHASE];

function ExtensionBar({ title, hidden, onBack }: SharePageBarProps) {
  useEffect(() => {
    void shareExtensionModule.setBar(
      title,
      SHARE_PAGE_WORDS.CANCEL,
      onBack === undefined ? null : SHARE_PAGE_WORDS.BACK,
      hidden,
    );

    if (onBack === undefined) return undefined;
    const pressed = shareExtensionModule.addListener("onBack", onBack);

    return () => pressed.remove();
  }, [title, hidden, onBack]);

  return null;
}

function copyWords(words: string, onCopied?: () => void) {
  void shareExtensionModule.copyWords(words).then(() => {
    buzz(BUZZ.LIGHT);
    onCopied?.();
  });
}

function followBarRoom(moved: () => void) {
  const following = shareExtensionModule.addListener("onBarRoom", moved);

  return () => following.remove();
}

const cancel = () => void shareExtensionModule.cancel();

const barRoomNow = () => shareExtensionModule.barRoom() ?? undefined;

async function attachmentsOf(
  pictures: readonly SharedPicture[],
): Promise<readonly AgentAttachment[] | undefined> {
  const read = await Promise.all(pictures.map(({ file }) => shareExtensionModule.picture(file)));

  return read.every((data) => data !== null)
    ? pictures.map(({ name }, index) => ({
        name,
        mediaType: AGENT_ATTACHMENT_TYPE.JPEG,
        data: read[index] ?? "",
      }))
    : undefined;
}

let tokenRead: Promise<string | undefined> | undefined;

function currentToken(origin: string): Promise<string | undefined> {
  tokenRead ??= extensionToken(origin, shareExtensionModule.accessToken())
    .catch(() => undefined)
    .finally(() => {
      tokenRead = undefined;
    });

  return tokenRead;
}

function serviceOf(snapshot: ShareSnapshotRead) {
  return {
    origin: snapshot.service.origin,
    client: { platform: CLIENT_PLATFORM.IOS, version: shareExtensionModule.appVersion },
  };
}

function readerOf(snapshot: ShareSnapshotRead): ShareReader {
  return {
    accountId: snapshot.accountId,
    token: Effect.promise(() => currentToken(snapshot.service.origin)),
    service: serviceOf(snapshot),
  };
}

function standingReaderOf(snapshot: ShareSnapshotRead | undefined) {
  const workspaceId = snapshot?.destinations?.workspaceId;

  if (snapshot === undefined || workspaceId === undefined) return undefined;

  return (page: string) => linkStandingFromExtension(workspaceId, page, readerOf(snapshot));
}

const NO_CHATS: ReadonlyMap<string, ShareChat> = new Map();

const NONE_FAILED: ReadonlySet<string> = new Set();

function useLiveChats(snapshot: ShareSnapshotRead | undefined) {
  const [live, setLive] = useState(NO_CHATS);
  const [failed, setFailed] = useState(NONE_FAILED);
  const [reading] = useState(() => new Set<string>());

  const read = useCallback(
    (place: Pick<ShareDestination, "id" | "kind">) => {
      if (snapshot === undefined || reading.has(place.id)) return;
      reading.add(place.id);
      setFailed((was) => new Set([...was].filter((id) => id !== place.id)));

      void chatFromExtension(place, readerOf(snapshot))
        .catch(() => undefined)
        .then((chat) => {
          reading.delete(place.id);

          if (chat === undefined) setFailed((was) => new Set(was).add(place.id));
          else setLive((was) => new Map(was).set(place.id, chat));
        });
    },
    [snapshot, reading],
  );

  return { live, failed, read };
}

const NO_THREADS: ShareThreads = new Map();

function useLiveThreads(snapshot: ShareSnapshotRead | undefined) {
  const [threads, setThreads] = useState(NO_THREADS);
  const [reading] = useState(() => new Map<string, Set<string>>());

  const read = useCallback(
    (thread: ShareOpenThread) => {
      const roots = reading.get(thread.to) ?? new Set<string>();

      if (snapshot === undefined || roots.has(thread.root)) return;
      reading.set(thread.to, roots.add(thread.root));
      setThreads((was) => withShareThread(was, thread, (held) => ({ ...held, failed: false })));

      void threadFromExtension(thread, readerOf(snapshot))
        .catch(() => undefined)
        .then((answer) => {
          roots.delete(thread.root);
          setThreads((was) =>
            withShareThread(was, thread, (held) =>
              answer === undefined ? { ...held, failed: true } : { read: answer, failed: false },
            ),
          );
        });
    },
    [snapshot, reading],
  );

  return { threads, read };
}

function useSharedPills(pictures: readonly SharedPicture[]): ComposerPills {
  const field = useRef<PillFieldHandle>(null);

  return useMemo(
    () => ({
      field,
      onAtWord: () => undefined,
      files: new Set(pictures.map(({ name }) => name)),
      thumbnails: new Map(pictures.map(({ name, file }) => [name, file])),
    }),
    [pictures],
  );
}

export function ShareExtensionPage() {
  const [snapshot, setSnapshot] = useState<ShareSnapshotRead | undefined>(undefined);
  const [destinations, setDestinations] = useState<ShareDestinations | undefined>(undefined);
  const [kept, setKept] = useState(NO_CHATS);
  const { live, failed, read: readChat } = useLiveChats(snapshot);
  const { threads, read: readThread } = useLiveThreads(snapshot);
  const chats = useMemo(() => new Map([...kept, ...live]), [kept, live]);
  const readStanding = useMemo(() => standingReaderOf(snapshot), [snapshot]);
  const pickedId = useRef<string | undefined>(undefined);
  const [suggestedPick, setSuggestedPick] = useState<string | undefined>(undefined);
  const [shared, setShared] = useState<SharedField>({ words: "", pictures: [] });
  const [words, setWords] = useState("");
  const [phase, setPhase] = useState<PagePhase>(PAGE_PHASE.READING);
  const [note, setNote] = useState<string | undefined>(undefined);

  const [keyOf] = useState(() => shareSendKeys(randomUUID));

  const pills = useSharedPills(shared.pictures);
  const barRoom = useSyncExternalStore(followBarRoom, barRoomNow);

  const pictureOf = useCallback(
    (userId: string | undefined) =>
      userId === undefined ? undefined : snapshot?.pictures.get(userId),
    [snapshot],
  );

  useEffect(() => {
    let standing = true;

    void Promise.all([
      shareExtensionModule.snapshot(),
      shareExtensionModule.sharedItems(),
      shareExtensionModule.suggestedConversation(),
    ]).then(([json, items, suggestedConversation]) => {
      if (!standing) return;
      const read = json === null ? undefined : shareSnapshotRead(json);

      const field = sharedField({
        texts: items.texts ?? [],
        links: items.links ?? [],
        title: items.title,
        pictures: items.pictures ?? [],
      });

      setSnapshot(read);
      setDestinations(read?.destinations);
      setKept(json === null ? NO_CHATS : shareChatsRead(json));
      setSuggestedPick(suggestedSharePick(suggestedConversation ?? undefined, read?.destinations));
      setShared(field);
      setWords(field.words);
      setPhase(PAGE_PHASE.READY);

      if (read === undefined) setNote(SHARE_EXTENSION_WORDS.SIGNED_OUT);
      else if ((items.leftOut ?? 0) > 0) setNote(SHARE_EXTENSION_WORDS.LEFT_OUT);
    });

    requestAnimationFrame(() => void shareExtensionModule.drawn());

    return () => {
      standing = false;
    };
  }, []);

  useEffect(() => {
    const held = snapshot?.destinations;

    if (snapshot === undefined || held === undefined) return;

    void destinationsFromExtension(held.workspaceId, readerOf(snapshot))
      .catch(() => undefined)
      .then((read) => {
        if (read === undefined) return;
        setDestinations(freshShareDestinations(held, read, snapshot.accountId, pickedId.current));
      });
  }, [snapshot]);

  const onPicked = useCallback(
    (picked: SharePicked | undefined) => {
      pickedId.current = picked?.id;

      if (picked === undefined) return;

      if (picked.thread === undefined) readChat(picked);
      else readThread({ to: picked.id, root: picked.thread });
    },
    [readChat, readThread],
  );

  const send = async (to: string, sent: string, thread: string | undefined) => {
    if (snapshot === undefined) return;

    const pictures = sharedPicturesIn(sent, shared.pictures);
    const attachments = await attachmentsOf(pictures);

    if (attachments === undefined) {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);

      return;
    }

    const chief = destinations?.chief;
    const rows = destinations?.rows ?? [];
    const all = chief === undefined ? rows : [chief, ...rows];

    const sending = shareSendOf({
      to,
      thread,
      rows: all,
      text: sent,
      attachments,
      keyOf: (place) => keyOf(sent, { to: place, thread }),
    });

    if (sending === undefined) {
      setPhase(PAGE_PHASE.READY);

      return;
    }

    const token = await currentToken(snapshot.service.origin);

    const answer = await sendFromExtension(sending, token, serviceOf(snapshot)).catch(() => ({
      went: false,
      noToken: false,
    }));

    if (answer.went) {
      const target = all.find((row) => row.id === to);

      if (
        target !== undefined &&
        target.kind === SHARE_DESTINATION_KIND.MANAGER &&
        destinations !== undefined
      ) {
        await shareExtensionModule
          .donateManager(
            managerSuggestionDonationOf({
              workspaceId: destinations.workspaceId,
              agentId: target.id,
              name: target.name,
              face: target.face,
            }),
          )
          .catch(() => undefined);
      }

      await shareExtensionModule.finish();

      return;
    }

    const share = keptShare(sent, shared.pictures);

    const draft = shareDraftJson({
      accountId: snapshot.accountId,
      prompt: share.words,
      ...(share.pictures.length === 0
        ? undefined
        : { pictures: SHARE_DRAFT_PICTURE_FILES.slice(0, share.pictures.length) }),
      destinations: [to],
      keys: { [to]: keyOf(sent, { to, thread }) },
      ...(thread === undefined ? undefined : { thread }),
      keptAt: Date.now(),
    });

    const draftKept = await shareExtensionModule.keepDraft(
      draft,
      share.pictures.map(({ file }) => file),
    );

    setNote(draftKept ? shareKeptNote(answer) : SHARE_EXTENSION_WORDS.NOT_KEPT);
    setPhase(draftKept ? PAGE_PHASE.KEPT : PAGE_PHASE.READY);
  };

  const onReact = async (agentId: string, press: ManagerChatReactionPress) => {
    if (snapshot === undefined) return false;

    const token = await currentToken(snapshot.service.origin);

    return reactFromExtension(agentId, press, token, serviceOf(snapshot)).catch(() => false);
  };

  const onSend = (to: string, sent: string, thread: string | undefined) => {
    if (phase !== PAGE_PHASE.READY || snapshot === undefined) return false;
    setPhase(PAGE_PHASE.SENDING);
    setNote(undefined);
    void send(to, sent, thread).catch(() => {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);
    });

    return false;
  };

  return (
    <ReadLinkStandingsProvider read={readStanding}>
      <CopyWordsProvider copyWords={copyWords}>
        <SharePage
          Bar={ExtensionBar}
          barRoom={barRoom}
          destinations={destinations}
          chats={chats}
          failedChats={failed}
          threadOf={(to, root) => threads.get(to)?.get(root)}
          onRetryThread={readThread}
          onPicked={onPicked}
          readerId={snapshot?.accountId}
          pictureOf={pictureOf}
          onReact={onReact}
          words={words}
          onWords={setWords}
          pills={pills}
          holdsPictures={sharedPicturesIn(words, shared.pictures).length > 0}
          opening={phase === PAGE_PHASE.READING}
          initialPicks={suggestedPick === undefined ? undefined : [suggestedPick]}
          held={phase !== PAGE_PHASE.READY || snapshot === undefined}
          sending={phase === PAGE_PHASE.SENDING}
          note={note}
          onSend={onSend}
          onCancel={cancel}
        />
      </CopyWordsProvider>
    </ReadLinkStandingsProvider>
  );
}
