import { SHARE_PAGE_WORDS } from "@repo/features/ios-share-page-model";
import { shareSendsOf } from "@repo/features/ios-share-send";
import { randomUUID } from "expo-crypto";
import { useNavigation, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StackShareBar } from "../share/share-bar.js";
import { SharePage } from "../share/share-page.js";
import { useShareSend } from "../share/use-share-send.js";
import { useShareDestinations } from "../share-sheet.js";
import { useAttachedPictures } from "../use-attached-pictures.js";
import { usePillField } from "../use-pill-field.js";

export interface ShareDraftOpened {
  readonly prompt: string;
  readonly destinations: readonly string[];
  readonly pictures: readonly string[] | undefined;
  readonly repository: string | undefined;
  /** The key each place's write went under in the share sheet, by its id, which a send here reuses, so a write that landed unanswered is never made twice. */
  readonly keys: ReadonlyMap<string, string>;
  /** The id New task's task was minted under in the share sheet, where it sent New task. */
  readonly taskId: string | undefined;
}

interface KeyedWords {
  readonly words: string;
  readonly keys: Map<string, string>;
  readonly taskId: string;
}

export function ShareDraftScreen({ draft }: { readonly draft: ShareDraftOpened }) {
  const router = useRouter();
  const navigation = useNavigation();
  const destinations = useShareDestinations();
  const send = useShareSend();
  const [words, setWords] = useState(draft.prompt);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const pictures = useAttachedPictures(setNote, draft.pictures);
  const field = usePillField(words, setWords, pictures);

  const [firstKeyed] = useState<KeyedWords>(() => ({
    words: draft.prompt,
    keys: new Map(draft.keys),
    taskId: draft.taskId ?? randomUUID(),
  }));

  const keyed = useRef(firstKeyed);

  const keyOf = (to: string) => {
    const kept = keyed.current.keys.get(to) ?? randomUUID();
    keyed.current.keys.set(to, kept);

    return kept;
  };

  const onSend = (
    to: readonly string[],
    sent: string,
    leftTicked: (places: readonly string[]) => void,
  ) => {
    if (destinations === undefined || sending || pictures.opening) return false;

    // Note that edited words are a new message, sent under keys of their own, since a key the service already took answers as that write again and drops the edit.
    if (sent.trim() !== keyed.current.words.trim()) {
      keyed.current = { words: sent, keys: new Map(), taskId: randomUUID() };
    }

    const { taskId } = keyed.current;

    const sends = shareSendsOf({
      to,
      rows: destinations.rows,
      text: sent,
      attachments: pictures.files ?? [],
      keyOf,
      newTask: { taskId, workspaceId: destinations.workspaceId, repository: draft.repository },
    });

    setSending(true);
    setNote(undefined);
    void send(sends).then((failed) => {
      setSending(false);

      if (failed.length === 0) {
        if (navigation.isFocused()) router.back();

        return;
      }

      // Note that only the places it did not reach stay ticked, since a send again with the words edited goes under fresh keys and New task's fresh id, and would make a second task of one that went.
      leftTicked(failed);
      setNote(SHARE_PAGE_WORDS.notSent(failed.length));
    });

    return false;
  };

  return (
    <SharePage
      Bar={StackShareBar}
      destinations={destinations}
      words={words}
      onWords={setWords}
      pills={field.pills}
      holdsPictures={pictures.attached.length > 0}
      initialTicked={draft.destinations}
      note={note ?? pictures.refusal}
      onSend={onSend}
      onCancel={() => router.back()}
    />
  );
}
