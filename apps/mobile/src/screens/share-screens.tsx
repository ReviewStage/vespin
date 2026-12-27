import { SHARE_PAGE_WORDS, type ShareOpenThread } from "@repo/features/ios-share-page-model";
import { shareSendKeys, shareSendOf } from "@repo/features/ios-share-send";
import { SHARE_DESTINATION_KIND } from "@repo/features/ios-share-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useNavigation, useRouter } from "expo-router";
import { useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useMemberPictures } from "../member-pictures.js";
import { StackShareBar } from "../share/share-bar.js";
import { SharePage } from "../share/share-page.js";
import { useShareReact } from "../share/use-share-react.js";
import { useShareSend } from "../share/use-share-send.js";
import { useShareThread } from "../share/use-share-thread.js";
import { useShareChats, useShareDestinations } from "../share-sheet.js";
import { donateManagerSuggestion } from "../share-suggestion.js";
import { useAttachedPictures } from "../use-attached-pictures.js";
import { useBarRoom } from "../use-bar-room.js";
import { usePillField } from "../use-pill-field.js";

export interface ShareDraftOpened {
  readonly prompt: string;
  readonly destinations: readonly string[];
  readonly pictures: readonly string[] | undefined;
  readonly keys: ReadonlyMap<string, string>;
  readonly thread: string | undefined;
}

function openedThread({
  destinations: [to],
  thread,
}: ShareDraftOpened): ShareOpenThread | undefined {
  return to === undefined || thread === undefined ? undefined : { to, root: thread };
}

export function ShareDraftScreen({ draft }: { readonly draft: ShareDraftOpened }) {
  const router = useRouter();
  const navigation = useNavigation();
  const destinations = useShareDestinations();
  const chats = useShareChats(destinations);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const send = useShareSend();
  const barRoom = useBarRoom();
  const react = useShareReact();
  const pictureOf = useMemberPictures();
  const [words, setWords] = useState(draft.prompt);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const pictures = useAttachedPictures(setNote, draft.pictures);
  const field = usePillField(words, setWords, pictures);

  const [initialThread] = useState(() => openedThread(draft));
  const thread = useShareThread(initialThread);

  const [keyOf] = useState(() =>
    shareSendKeys(randomUUID, { words: draft.prompt, thread: draft.thread, keys: draft.keys }),
  );

  const onSend = (to: string, sent: string, root: string | undefined) => {
    if (destinations === undefined || sending || pictures.opening) return false;

    const all =
      destinations.chief === undefined
        ? destinations.rows
        : [destinations.chief, ...destinations.rows];

    const share = shareSendOf({
      to,
      thread: root,
      rows: all,
      text: sent,
      attachments: pictures.files ?? [],
      keyOf: (place) => keyOf(sent, { to: place, thread: root }),
    });

    if (share === undefined) return false;

    setSending(true);
    setNote(undefined);
    void send(share).then((went) => {
      setSending(false);

      if (!went) {
        setNote(SHARE_PAGE_WORDS.NOT_SENT);

        return;
      }

      const target = all.find((row) => row.id === to);

      if (target !== undefined && target.kind === SHARE_DESTINATION_KIND.MANAGER) {
        donateManagerSuggestion({
          workspaceId: destinations.workspaceId,
          agentId: target.id,
          name: target.name,
          face: target.face,
        });
      }

      if (navigation.isFocused()) router.back();
    });

    return false;
  };

  return (
    <SharePage
      Bar={StackShareBar}
      barRoom={barRoom}
      destinations={destinations}
      chats={chats}
      {...thread}
      readerId={readerId}
      pictureOf={pictureOf}
      words={words}
      onWords={setWords}
      pills={field.pills}
      holdsPictures={pictures.attached.length > 0}
      opening={false}
      initialPicks={draft.destinations}
      initialThread={initialThread}
      note={note ?? pictures.refusal}
      onSend={onSend}
      onReact={react}
      onCancel={() => router.back()}
    />
  );
}
