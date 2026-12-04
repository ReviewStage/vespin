import { AGENT_ATTACHMENT_TYPE, type AgentAttachment } from "@repo/features/agent-wire";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import {
  keptShare,
  SHARE_EXTENSION_WORDS,
  type SharedField,
  type SharedPicture,
  sharedField,
  sharedPicturesIn,
  shareStartedNotice,
} from "@repo/features/ios-share-extension";
import { SHARE_NEW_TASK_ID, SHARE_PAGE_WORDS } from "@repo/features/ios-share-page-model";
import { shareSendsOf } from "@repo/features/ios-share-send";
import {
  SHARE_DRAFT_PICTURE_FILES,
  type ShareSnapshotRead,
  shareDraftJson,
  shareSnapshotRead,
} from "@repo/features/ios-share-wire";
import type { ComposerPills, PillFieldHandle } from "@repo/ui-native/share-sheet";
import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { shareExtensionModule } from "./share-extension-module.js";
import { sendFromExtension } from "./share-extension-send.js";
import { SharePage, type SharePageBarProps } from "./share-page.js";

const PAGE_PHASE = {
  READING: "reading",
  READY: "ready",
  SENDING: "sending",
  KEPT: "kept",
} as const;

type PagePhase = (typeof PAGE_PHASE)[keyof typeof PAGE_PHASE];

function ExtensionBar({ onSearch }: SharePageBarProps) {
  useEffect(() => {
    void shareExtensionModule.setBar(
      SHARE_PAGE_WORDS.TITLE,
      SHARE_PAGE_WORDS.SEARCH,
      SHARE_PAGE_WORDS.CANCEL,
    );
    const listening = shareExtensionModule.addListener("onSearch", ({ text }) => onSearch(text));

    return () => listening.remove();
  }, [onSearch]);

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

function newTaskPlace(snapshot: ShareSnapshotRead) {
  const workspaceId =
    snapshot.destinations?.workspaceId ??
    snapshot.chosenWorkspaceId ??
    snapshot.workspaces[0]?.id ??
    "";

  const repository = snapshot.workspaces.find((each) => each.id === workspaceId)?.repositories[0];

  return { workspaceId, repository };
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
  const [shared, setShared] = useState<SharedField>({ words: "", pictures: [] });
  const [words, setWords] = useState("");
  const [phase, setPhase] = useState<PagePhase>(PAGE_PHASE.READING);
  const [note, setNote] = useState<string | undefined>(undefined);

  const [firstKeyed] = useState(() => ({
    words: "",
    keys: new Map<string, string>(),
    taskId: randomUUID(),
  }));

  const keyed = useRef(firstKeyed);

  const pills = useSharedPills(shared.pictures);

  useEffect(() => {
    let standing = true;

    void Promise.all([shareExtensionModule.snapshot(), shareExtensionModule.sharedItems()]).then(
      ([json, items]) => {
        if (!standing) return;
        const read = json === null ? undefined : shareSnapshotRead(json);

        const field = sharedField({
          texts: items.texts ?? [],
          links: items.links ?? [],
          title: items.title,
          pictures: items.pictures ?? [],
        });

        setSnapshot(read);
        setShared(field);
        setWords(field.words);
        setPhase(PAGE_PHASE.READY);

        if (read === undefined) setNote(SHARE_EXTENSION_WORDS.SIGNED_OUT);
        else if ((items.leftOut ?? 0) > 0) setNote(SHARE_EXTENSION_WORDS.LEFT_OUT);
      },
    );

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

  const send = async (
    to: readonly string[],
    sent: string,
    leftTicked: (places: readonly string[]) => void,
  ) => {
    if (snapshot === undefined) return;

    if (sent.trim() !== keyed.current.words.trim()) {
      keyed.current = { words: sent, keys: new Map(), taskId: randomUUID() };
    }

    const { taskId } = keyed.current;
    const pictures = sharedPicturesIn(sent, shared.pictures);
    const attachments = await attachmentsOf(pictures);

    if (attachments === undefined) {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);

      return;
    }

    const place = newTaskPlace(snapshot);

    const sends = shareSendsOf({
      to,
      rows: snapshot.destinations?.rows ?? [],
      text: sent,
      attachments,
      keyOf,
      newTask: { taskId, ...place },
    });

    const token = (await shareExtensionModule.accessToken().catch(() => null)) ?? undefined;

    const { failed, started } = await sendFromExtension(sends, token, {
      origin: snapshot.service.origin,
      client: { platform: CLIENT_PLATFORM.IOS, version: shareExtensionModule.appVersion },
    }).catch(() => ({ failed: sends.map(({ to: place }) => place), started: undefined }));

    if (started !== undefined) {
      const notice = shareStartedNotice(started);
      await shareExtensionModule
        .notify(notice.id, notice.title, notice.body, notice.payload)
        .catch(() => false);
    }

    if (failed.length === 0) {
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
      ...(place.workspaceId === "" ? undefined : { workspaceId: place.workspaceId }),
      ...(place.repository === undefined ? undefined : { repository: place.repository }),
      destinations: failed,
      keys: Object.fromEntries(failed.map((each) => [each, keyOf(each)])),
      ...(failed.includes(SHARE_NEW_TASK_ID) ? { taskId } : undefined),
      keptAt: Date.now(),
    });

    const kept = await shareExtensionModule.keepDraft(
      draft,
      share.pictures.map(({ file }) => file),
    );

    leftTicked(failed);
    setNote(kept ? SHARE_EXTENSION_WORDS.kept(failed.length) : SHARE_EXTENSION_WORDS.NOT_KEPT);
    setPhase(kept ? PAGE_PHASE.KEPT : PAGE_PHASE.READY);
  };

  const onSend = (
    to: readonly string[],
    sent: string,
    leftTicked: (places: readonly string[]) => void,
  ) => {
    if (phase !== PAGE_PHASE.READY || snapshot === undefined) return false;
    setPhase(PAGE_PHASE.SENDING);
    setNote(undefined);
    void send(to, sent, leftTicked).catch(() => {
      setNote(SHARE_EXTENSION_WORDS.NOT_KEPT);
      setPhase(PAGE_PHASE.READY);
    });

    return false;
  };

  return (
    <SharePage
      Bar={ExtensionBar}
      destinations={snapshot?.destinations}
      words={words}
      onWords={setWords}
      pills={pills}
      holdsPictures={sharedPicturesIn(words, shared.pictures).length > 0}
      held={phase !== PAGE_PHASE.READY || snapshot === undefined}
      note={note}
      onSend={onSend}
      onCancel={() => undefined}
    />
  );
}
