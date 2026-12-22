import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import { type ShareChat, shareChatsRead } from "@repo/features/ios-share-chats";
import {
  keptShare,
  SHARE_EXTENSION_WORDS,
  type SharedField,
  type SharedPicture,
  sharedField,
  sharedPicturesIn,
  shareKeptNote,
} from "@repo/features/ios-share-extension";
import { SHARE_PAGE_WORDS } from "@repo/features/ios-share-page-model";
import { shareSendOf } from "@repo/features/ios-share-send";
import {
  managerSuggestionDonationOf,
  SHARE_DESTINATION_KIND,
  SHARE_DRAFT_PICTURE_FILES,
  type ShareSnapshotRead,
  shareDraftJson,
  shareSnapshotRead,
  suggestedSharePick,
} from "@repo/features/ios-share-wire";
import type { ManagerChatReactionPress } from "@repo/features/manager-chat-live";
import type { ComposerPills, PillFieldHandle } from "@repo/ui-native/share-sheet";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { shareExtensionModule } from "./share-extension-module.js";
import { extensionToken, reactFromExtension, sendFromExtension } from "./share-extension-send.js";
import { SharePage } from "./share-page.js";

const PAGE_PHASE = {
  READING: "reading",
  READY: "ready",
  SENDING: "sending",
  KEPT: "kept",
} as const;

type PagePhase = (typeof PAGE_PHASE)[keyof typeof PAGE_PHASE];

function ExtensionBar() {
  useEffect(() => {
    void shareExtensionModule.setBar(SHARE_PAGE_WORDS.TITLE, SHARE_PAGE_WORDS.CANCEL);
  }, []);

  return null;
}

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

function sendingToken(origin: string): Promise<string | undefined> {
  return extensionToken(origin, shareExtensionModule.accessToken()).catch(() => undefined);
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
  const [chats, setChats] = useState<ReadonlyMap<string, ShareChat> | undefined>(undefined);
  const [suggestedPick, setSuggestedPick] = useState<string | undefined>(undefined);
  const [shared, setShared] = useState<SharedField>({ words: "", pictures: [] });
  const [words, setWords] = useState("");
  const [phase, setPhase] = useState<PagePhase>(PAGE_PHASE.READING);
  const [note, setNote] = useState<string | undefined>(undefined);

  const [firstKeyed] = useState(() => ({ words: "", keys: new Map<string, string>() }));

  const keyed = useRef(firstKeyed);

  const pills = useSharedPills(shared.pictures);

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
      setChats(json === null ? undefined : shareChatsRead(json));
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

  const keyOf = (to: string) => {
    const kept = keyed.current.keys.get(to) ?? randomUUID();
    keyed.current.keys.set(to, kept);

    return kept;
  };

  const send = async (to: string, sent: string) => {
    if (snapshot === undefined) return;

    if (sent.trim() !== keyed.current.words.trim()) {
      keyed.current = { words: sent, keys: new Map() };
    }

    const pictures = sharedPicturesIn(sent, shared.pictures);
    const attachments = await attachmentsOf(pictures);

    if (attachments === undefined) {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);

      return;
    }

    const chief = snapshot.destinations?.chief;
    const rows = snapshot.destinations?.rows ?? [];
    const all = chief === undefined ? rows : [chief, ...rows];

    const sending = shareSendOf({
      to,
      rows: all,
      text: sent,
      attachments,
      keyOf,
    });

    if (sending === undefined) {
      setPhase(PAGE_PHASE.READY);

      return;
    }

    const token = await sendingToken(snapshot.service.origin);

    const answer = await sendFromExtension(sending, token, {
      origin: snapshot.service.origin,
      client: { platform: CLIENT_PLATFORM.IOS, version: shareExtensionModule.appVersion },
    }).catch(() => ({ went: false, noToken: false }));

    if (answer.went) {
      const target = all.find((row) => row.id === to);

      if (
        target !== undefined &&
        target.kind === SHARE_DESTINATION_KIND.MANAGER &&
        snapshot.destinations !== undefined
      ) {
        await shareExtensionModule
          .donateManager(
            managerSuggestionDonationOf({
              workspaceId: snapshot.destinations.workspaceId,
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
      keys: { [to]: keyOf(to) },
      keptAt: Date.now(),
    });

    const kept = await shareExtensionModule.keepDraft(
      draft,
      share.pictures.map(({ file }) => file),
    );

    setNote(kept ? shareKeptNote(answer) : SHARE_EXTENSION_WORDS.NOT_KEPT);
    setPhase(kept ? PAGE_PHASE.KEPT : PAGE_PHASE.READY);
  };

  const onReact = async (agentId: string, press: ManagerChatReactionPress) => {
    if (snapshot === undefined) return false;

    const token = await sendingToken(snapshot.service.origin);

    return reactFromExtension(agentId, press, token, {
      origin: snapshot.service.origin,
      client: { platform: CLIENT_PLATFORM.IOS, version: shareExtensionModule.appVersion },
    }).catch(() => false);
  };

  const onSend = (to: string, sent: string) => {
    if (phase !== PAGE_PHASE.READY || snapshot === undefined) return false;
    setPhase(PAGE_PHASE.SENDING);
    setNote(undefined);
    void send(to, sent).catch(() => {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);
    });

    return false;
  };

  return (
    <SharePage
      Bar={ExtensionBar}
      destinations={snapshot?.destinations}
      chats={chats}
      readerId={snapshot?.accountId}
      onReact={onReact}
      words={words}
      onWords={setWords}
      pills={pills}
      holdsPictures={sharedPicturesIn(words, shared.pictures).length > 0}
      initialPicks={suggestedPick === undefined ? undefined : [suggestedPick]}
      held={phase !== PAGE_PHASE.READY || snapshot === undefined}
      sending={phase === PAGE_PHASE.SENDING}
      note={note}
      onSend={onSend}
      onCancel={() => undefined}
    />
  );
}
